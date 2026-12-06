-- Phase 2: projects, site phases, one daily report per site per Bangkok work day,
-- report entries with client-generated ids, private photo attachments and
-- report revisions. Writes that change status go through narrow RPCs that check
-- the caller; everything else is plain RLS with explicit auth.uid() predicates.

-- ─── Helpers ────────────────────────────────────────────────────────────────
create function private.bkk_today() returns date language sql stable set search_path='' as $$
 select (now() at time zone 'Asia/Bangkok')::date
$$;

-- Site heads of the site, or heads of the site's organization.
create function private.manages_site(s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_members where site_id=s and user_id=(select auth.uid()) and role='site_head')
 or exists(select 1 from public.org_heads h join public.sites t on t.org_id=h.org_id where t.id=s and h.user_id=(select auth.uid()))
$$;
revoke all on function private.bkk_today(), private.manages_site(uuid) from public, anon;
grant execute on function private.bkk_today(), private.manages_site(uuid) to authenticated;

-- Phase 1 rename policy now states the caller explicitly instead of relying on
-- the RLS of site_members/org_heads, and checks the new row as well.
drop policy manage_title on public.assignments;
create policy manage_title on public.assignments for update to authenticated
 using (private.manages_site(site_id)) with check (private.manages_site(site_id));

-- Indexes for Phase 1 foreign keys used by policies.
create index sites_org_id_idx on public.sites(org_id);
create index site_members_site_id_idx on public.site_members(site_id);
create index org_heads_org_id_idx on public.org_heads(org_id);
create index assignments_site_id_idx on public.assignments(site_id);
create index assignments_contractor_id_idx on public.assignments(contractor_id);

-- ─── Projects and site phases ───────────────────────────────────────────────
create table public.projects(
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations,
 name text not null check (length(trim(name)) between 1 and 120)
);
create index projects_org_id_idx on public.projects(org_id);
alter table public.sites add column project_id uuid references public.projects;
create index sites_project_id_idx on public.sites(project_id);

create table public.phases(
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.sites on delete cascade,
 name text not null check (length(trim(name)) between 1 and 80),
 position int not null default 0,
 closed_at timestamptz,
 created_at timestamptz not null default now()
);
create index phases_site_id_idx on public.phases(site_id, position);

-- ─── Daily reports ──────────────────────────────────────────────────────────
-- status: open (no submission yet, may hold drafts) / submitted / no_work.
create table public.daily_reports(
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.sites on delete cascade,
 work_date date not null,
 status text not null default 'open' check (status in ('open','submitted','no_work')),
 no_work_reason text check (length(no_work_reason) <= 500),
 submitted_at timestamptz,
 submitted_by uuid references auth.users on delete set null,
 created_by uuid default auth.uid() references auth.users on delete set null,
 created_at timestamptz not null default now(),
 unique (site_id, work_date),
 check (status <> 'no_work' or length(trim(coalesce(no_work_reason,''))) > 0)
);
create index daily_reports_submitted_by_idx on public.daily_reports(submitted_by);
create index daily_reports_created_by_idx on public.daily_reports(created_by);

-- ─── Entries (id comes from the client so retries are idempotent) ───────────
create table public.report_entries(
 id uuid primary key,
 report_id uuid not null references public.daily_reports on delete cascade,
 site_id uuid not null references public.sites,
 author_id uuid not null default auth.uid() references auth.users,
 phase_id uuid not null references public.phases,
 phase_name text,
 description text not null default '' check (length(description) <= 4000),
 location text check (length(location) <= 200),
 workers int check (workers between 0 and 1000),
 materials text check (length(materials) <= 1000),
 next_plan text check (length(next_plan) <= 1000),
 status text not null default 'draft' check (status in ('draft','submitted')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 submitted_at timestamptz
);
create index report_entries_report_id_idx on public.report_entries(report_id);
create index report_entries_site_id_idx on public.report_entries(site_id);
create index report_entries_author_id_idx on public.report_entries(author_id);
create index report_entries_phase_id_idx on public.report_entries(phase_id);

-- ─── Photo attachments (path is derived, never chosen by the client) ────────
create table public.attachments(
 id uuid primary key,
 entry_id uuid not null references public.report_entries on delete cascade,
 site_id uuid not null references public.sites,
 author_id uuid not null default auth.uid() references auth.users,
 storage_path text generated always as (site_id::text || '/' || entry_id::text || '/' || id::text) stored unique,
 mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','image/heic','image/heif')),
 byte_size int check (byte_size between 1 and 15728640),
 taken_at timestamptz,
 added_at timestamptz not null default now()
);
create index attachments_entry_id_idx on public.attachments(entry_id);
create index attachments_site_id_idx on public.attachments(site_id);
create index attachments_author_id_idx on public.attachments(author_id);

-- ─── Revisions: a snapshot each time a report is submitted or marked ────────
create table public.report_revisions(
 id bigint generated always as identity primary key,
 report_id uuid not null references public.daily_reports on delete cascade,
 site_id uuid not null references public.sites,
 revision int not null,
 actor uuid references auth.users on delete set null,
 reason text not null,
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 unique (report_id, revision)
);
create index report_revisions_site_id_idx on public.report_revisions(site_id);
create index report_revisions_actor_idx on public.report_revisions(actor);

-- ─── Integrity triggers ─────────────────────────────────────────────────────
create function private.check_entry() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'UPDATE' and (new.id <> old.id or new.report_id <> old.report_id
     or new.site_id <> old.site_id or new.author_id <> old.author_id) then
  raise exception 'immutable_field' using errcode = '42501';
 end if;
 if not exists(select 1 from public.daily_reports r where r.id = new.report_id
     and r.site_id = new.site_id and r.status <> 'no_work') then
  raise exception 'report_mismatch' using errcode = '23514';
 end if;
 if not exists(select 1 from public.phases p where p.id = new.phase_id
     and p.site_id = new.site_id and p.closed_at is null) then
  raise exception 'phase_mismatch' using errcode = '23514';
 end if;
 new.updated_at := now();
 return new;
end $$;
create trigger check_entry before insert or update on public.report_entries
 for each row execute function private.check_entry();

create function private.check_attachment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.report_entries e where e.id = new.entry_id and e.site_id = new.site_id) then
  raise exception 'entry_mismatch' using errcode = '23514';
 end if;
 return new;
end $$;
create trigger check_attachment before insert on public.attachments
 for each row execute function private.check_attachment();
revoke all on function private.check_entry(), private.check_attachment() from public, anon, authenticated;

-- ─── Privileges and RLS ─────────────────────────────────────────────────────
alter table public.projects enable row level security;
alter table public.phases enable row level security;
alter table public.daily_reports enable row level security;
alter table public.report_entries enable row level security;
alter table public.attachments enable row level security;
alter table public.report_revisions enable row level security;
revoke all on public.projects, public.phases, public.daily_reports, public.report_entries,
 public.attachments, public.report_revisions from anon, authenticated;
grant all on public.projects, public.phases, public.daily_reports, public.report_entries,
 public.attachments, public.report_revisions to service_role;
grant select on public.projects, public.phases, public.daily_reports, public.report_entries,
 public.attachments, public.report_revisions to authenticated;
grant insert (site_id, work_date) on public.daily_reports to authenticated;
grant insert (id, report_id, site_id, phase_id, description, location, workers, materials, next_plan)
 on public.report_entries to authenticated;
-- Upserts repeat every payload column in the SET list; the trigger keeps ids fixed.
grant update (id, report_id, site_id, phase_id, description, location, workers, materials, next_plan)
 on public.report_entries to authenticated;
grant delete on public.report_entries, public.attachments to authenticated;
grant insert (id, entry_id, site_id, mime_type, byte_size, taken_at) on public.attachments to authenticated;

create policy projects_visible on public.projects for select to authenticated using (
 exists(select 1 from public.org_heads h where h.org_id = projects.org_id and h.user_id = (select auth.uid()))
 or exists(select 1 from public.sites s where s.project_id = projects.id and private.staff(s.id))
);
create policy phases_visible on public.phases for select to authenticated using (private.staff(site_id));

create policy reports_visible on public.daily_reports for select to authenticated using (private.staff(site_id));
create policy reports_open on public.daily_reports for insert to authenticated with check (
 private.staff(site_id) and created_by = (select auth.uid())
 and work_date between private.bkk_today() - 7 and private.bkk_today()
);

-- Drafts stay private to their author; submitted entries are visible to site staff.
create policy entries_visible on public.report_entries for select to authenticated using (
 private.staff(site_id) and (status = 'submitted' or author_id = (select auth.uid()))
);
create policy entries_add on public.report_entries for insert to authenticated with check (
 author_id = (select auth.uid()) and status = 'draft' and private.staff(site_id)
);
create policy entries_edit on public.report_entries for update to authenticated
 using (author_id = (select auth.uid()) and status = 'draft')
 with check (author_id = (select auth.uid()) and status = 'draft' and private.staff(site_id));
create policy entries_discard on public.report_entries for delete to authenticated
 using (author_id = (select auth.uid()) and status = 'draft');

create policy attachments_visible on public.attachments for select to authenticated using (
 private.staff(site_id) and exists(select 1 from public.report_entries e where e.id = attachments.entry_id
  and (e.status = 'submitted' or e.author_id = (select auth.uid())))
);
create policy attachments_add on public.attachments for insert to authenticated with check (
 author_id = (select auth.uid()) and private.staff(site_id)
 and exists(select 1 from public.report_entries e where e.id = attachments.entry_id
  and e.author_id = (select auth.uid()) and e.status = 'draft')
);
create policy attachments_remove on public.attachments for delete to authenticated using (
 author_id = (select auth.uid())
 and exists(select 1 from public.report_entries e where e.id = attachments.entry_id and e.status = 'draft')
);

create policy revisions_visible on public.report_revisions for select to authenticated using (private.staff(site_id));

-- ─── Private bucket for report photos: <site>/<entry>/<attachment> ──────────
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('report-files', 'report-files', false, 15728640,
 array['image/jpeg','image/png','image/webp','image/heic','image/heif']);

-- A file may only be uploaded to the path of an attachment row the caller owns on a draft.
create policy report_upload on storage.objects for insert to authenticated with check (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and a.author_id = (select auth.uid()) and e.status = 'draft')
);
create policy report_read on storage.objects for select to authenticated using (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and private.staff(a.site_id)
  and (e.status = 'submitted' or e.author_id = (select auth.uid())))
);
create policy report_remove on storage.objects for delete to authenticated using (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and a.author_id = (select auth.uid()) and e.status = 'draft')
);

-- ─── RPCs ───────────────────────────────────────────────────────────────────
-- Returns the one report for a site and day, creating it when allowed.
-- Invoker rights: the insert and select policies above decide.
create function public.ensure_report(p_site uuid, p_date date) returns public.daily_reports
language plpgsql security invoker set search_path='' as $$
declare r public.daily_reports;
begin
 select * into r from public.daily_reports where site_id = p_site and work_date = p_date;
 if not found then
  insert into public.daily_reports(site_id, work_date) values (p_site, p_date)
  on conflict (site_id, work_date) do nothing;
  select * into r from public.daily_reports where site_id = p_site and work_date = p_date;
 end if;
 if not found then raise exception 'forbidden' using errcode = '42501'; end if;
 return r;
end $$;

-- Submits one draft entry once its text and every photo are on the server.
create function public.submit_entry(p_entry uuid) returns public.report_entries
language plpgsql security definer set search_path='' as $$
declare e public.report_entries; total int; missing int;
begin
 select * into e from public.report_entries where id = p_entry for update;
 if not found or e.author_id is distinct from (select auth.uid()) or not private.staff(e.site_id) then
  raise exception 'entry_not_found' using errcode = 'P0002';
 end if;
 if e.status = 'submitted' then return e; end if;
 if length(trim(e.description)) = 0 then raise exception 'description_required' using errcode = '23514'; end if;
 select count(*), count(*) filter (where not exists(
   select 1 from storage.objects o where o.bucket_id = 'report-files' and o.name = a.storage_path))
 into total, missing from public.attachments a where a.entry_id = e.id;
 if total = 0 then raise exception 'photo_required' using errcode = '23514'; end if;
 if missing > 0 then raise exception 'files_incomplete' using errcode = '23514'; end if;
 update public.report_entries
 set status = 'submitted', submitted_at = now(),
     phase_name = (select p.name from public.phases p where p.id = e.phase_id)
 where id = e.id returning * into e;
 return e;
end $$;

create function private.snapshot_report(p_report uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'report', to_jsonb(r),
  'entries', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('attachments',
     (select coalesce(jsonb_agg(a.id order by a.added_at), '[]') from public.attachments a where a.entry_id = e.id))
     order by e.submitted_at)
   from public.report_entries e where e.report_id = r.id and e.status = 'submitted'), '[]'))
 from public.daily_reports r where r.id = p_report
$$;
revoke all on function private.snapshot_report(uuid) from public, anon, authenticated;

create function private.record_revision(p_report uuid, p_site uuid, p_reason text) returns void
language sql security definer set search_path='' as $$
 insert into public.report_revisions(report_id, site_id, revision, actor, reason, snapshot)
 select p_report, p_site, coalesce(max(revision), 0) + 1, (select auth.uid()), p_reason, private.snapshot_report(p_report)
 from public.report_revisions where report_id = p_report
$$;
revoke all on function private.record_revision(uuid, uuid, text) from public, anon, authenticated;

-- Site staff submit the day's report when at least one entry is submitted.
create function public.submit_report(p_report uuid) returns public.daily_reports
language plpgsql security definer set search_path='' as $$
declare r public.daily_reports;
begin
 select * into r from public.daily_reports where id = p_report for update;
 if not found or not private.staff(r.site_id) then raise exception 'report_not_found' using errcode = 'P0002'; end if;
 if r.status = 'submitted' then return r; end if;
 if r.status = 'no_work' then raise exception 'report_no_work' using errcode = '23514'; end if;
 if not exists(select 1 from public.report_entries where report_id = r.id and status = 'submitted') then
  raise exception 'entries_required' using errcode = '23514';
 end if;
 update public.daily_reports set status = 'submitted', submitted_at = now(), submitted_by = (select auth.uid())
 where id = r.id returning * into r;
 perform private.record_revision(r.id, r.site_id, 'submit');
 return r;
end $$;

-- "No work today" with a reason, only while nothing has been submitted.
create function public.mark_no_work(p_report uuid, p_reason text) returns public.daily_reports
language plpgsql security definer set search_path='' as $$
declare r public.daily_reports;
begin
 select * into r from public.daily_reports where id = p_report for update;
 if not found or not private.staff(r.site_id) then raise exception 'report_not_found' using errcode = 'P0002'; end if;
 if r.status = 'no_work' then return r; end if;
 if r.status = 'submitted' or exists(select 1 from public.report_entries where report_id = r.id and status = 'submitted') then
  raise exception 'report_has_entries' using errcode = '23514';
 end if;
 if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'reason_required' using errcode = '23514'; end if;
 update public.daily_reports set status = 'no_work', no_work_reason = trim(p_reason),
   submitted_at = now(), submitted_by = (select auth.uid())
 where id = r.id returning * into r;
 perform private.record_revision(r.id, r.site_id, 'no_work');
 return r;
end $$;

revoke all on function public.ensure_report(uuid, date), public.submit_entry(uuid),
 public.submit_report(uuid), public.mark_no_work(uuid, text) from public, anon;
grant execute on function public.ensure_report(uuid, date), public.submit_entry(uuid),
 public.submit_report(uuid), public.mark_no_work(uuid, text) to authenticated;

-- Report status changes are audited like access changes.
create trigger audit_reports after update of status on public.daily_reports
 for each row execute function private.audit_access();
