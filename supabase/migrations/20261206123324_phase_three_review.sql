-- Phase 3: review, comments, follow-ups, revisions of returned entries,
-- owner management of sites/phases/covers, and display names.

-- ─── Profiles: names people can see of the people they work with ────────────
create table public.profiles(
 id uuid primary key references auth.users on delete cascade,
 email text,
 display_name text not null check (length(trim(display_name)) between 1 and 60)
);
insert into public.profiles(id, email, display_name)
select id, email, coalesce(nullif(split_part(email, '@', 1), ''), 'user') from auth.users
on conflict (id) do nothing;

create function private.create_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id, email, display_name)
 values (new.id, new.email, coalesce(nullif(split_part(new.email, '@', 1), ''), 'user'))
 on conflict (id) do nothing;
 return new;
end $$;
create trigger create_profile after insert on auth.users for each row execute function private.create_profile();

-- p is a staff member (site member or head of the site's org) of site s.
create function private.staff_of(s uuid, p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_members where site_id = s and user_id = p)
 or exists(select 1 from public.org_heads h join public.sites t on t.org_id = h.org_id where t.id = s and h.user_id = p)
$$;

-- The caller may see p's profile when both work on a common site.
create function private.can_see_profile(p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select p = (select auth.uid()) or exists(
  select 1 from public.sites s
  where private.staff(s.id)
  and (private.staff_of(s.id, p) or exists(select 1 from public.assignments a where a.site_id = s.id and a.contractor_id = p)))
$$;
revoke all on function private.create_profile(), private.staff_of(uuid, uuid), private.can_see_profile(uuid) from public, anon;
grant execute on function private.staff_of(uuid, uuid), private.can_see_profile(uuid) to authenticated;

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant all on public.profiles to service_role;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy profiles_visible on public.profiles for select to authenticated using (private.can_see_profile(id));
create policy profiles_own on public.profiles for update to authenticated
 using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ─── Review state on entries; "returned" entries go back to their author ───
alter table public.report_entries
 add column review_status text not null default 'pending'
  check (review_status in ('pending','approved','needs_info','returned')),
 add column reviewed_by uuid references auth.users on delete set null,
 add column reviewed_at timestamptz;
alter table public.report_entries drop constraint report_entries_status_check;
alter table public.report_entries add constraint report_entries_status_check
 check (status in ('draft','submitted','returned'));
create index report_entries_reviewed_by_idx on public.report_entries(reviewed_by);
create index report_entries_review_queue_idx on public.report_entries(site_id, review_status) where status = 'submitted';

-- Visibility and editing now include returned entries (visible to staff, editable by the author).
drop policy entries_visible on public.report_entries;
drop policy entries_edit on public.report_entries;
drop policy entries_discard on public.report_entries;
create policy entries_visible on public.report_entries for select to authenticated using (
 private.staff(site_id) and (status in ('submitted','returned') or author_id = (select auth.uid()))
);
create policy entries_edit on public.report_entries for update to authenticated
 using (author_id = (select auth.uid()) and status in ('draft','returned'))
 with check (author_id = (select auth.uid()) and status in ('draft','returned') and private.staff(site_id));
create policy entries_discard on public.report_entries for delete to authenticated
 using (author_id = (select auth.uid()) and status = 'draft');

drop policy attachments_visible on public.attachments;
drop policy attachments_add on public.attachments;
drop policy attachments_remove on public.attachments;
create policy attachments_visible on public.attachments for select to authenticated using (
 private.staff(site_id) and exists(select 1 from public.report_entries e where e.id = attachments.entry_id
  and (e.status in ('submitted','returned') or e.author_id = (select auth.uid())))
);
create policy attachments_add on public.attachments for insert to authenticated with check (
 author_id = (select auth.uid()) and private.staff(site_id)
 and exists(select 1 from public.report_entries e where e.id = attachments.entry_id
  and e.author_id = (select auth.uid()) and e.status in ('draft','returned'))
);
create policy attachments_remove on public.attachments for delete to authenticated using (
 author_id = (select auth.uid())
 and exists(select 1 from public.report_entries e where e.id = attachments.entry_id and e.status in ('draft','returned'))
);

drop policy report_upload on storage.objects;
drop policy report_read on storage.objects;
drop policy report_remove on storage.objects;
create policy report_upload on storage.objects for insert to authenticated with check (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and a.author_id = (select auth.uid()) and e.status in ('draft','returned'))
);
create policy report_read on storage.objects for select to authenticated using (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and private.staff(a.site_id)
  and (e.status in ('submitted','returned') or e.author_id = (select auth.uid())))
);
create policy report_remove on storage.objects for delete to authenticated using (
 bucket_id = 'report-files' and exists(
  select 1 from public.attachments a join public.report_entries e on e.id = a.entry_id
  where a.storage_path = objects.name and a.author_id = (select auth.uid()) and e.status in ('draft','returned'))
);

-- ─── Comments on an entry (review actions are written by the review RPC) ───
create table public.entry_comments(
 id uuid primary key default gen_random_uuid(),
 entry_id uuid not null references public.report_entries on delete cascade,
 site_id uuid not null references public.sites,
 author_id uuid not null default auth.uid() references auth.users,
 kind text not null default 'comment' check (kind in ('comment','approved','needs_info','returned','resubmitted')),
 body text not null default '' check (length(body) <= 2000),
 created_at timestamptz not null default now(),
 check (kind not in ('comment','needs_info','returned') or length(trim(body)) > 0)
);
create index entry_comments_entry_id_idx on public.entry_comments(entry_id, created_at);
create index entry_comments_site_id_idx on public.entry_comments(site_id);
create index entry_comments_author_id_idx on public.entry_comments(author_id);
alter table public.entry_comments enable row level security;
revoke all on public.entry_comments from anon, authenticated;
grant all on public.entry_comments to service_role;
grant select on public.entry_comments to authenticated;
grant insert (entry_id, site_id, body) on public.entry_comments to authenticated;
create policy comments_visible on public.entry_comments for select to authenticated using (
 private.staff(site_id) and exists(select 1 from public.report_entries e where e.id = entry_comments.entry_id
  and (e.status in ('submitted','returned') or e.author_id = (select auth.uid())))
);
create policy comments_add on public.entry_comments for insert to authenticated with check (
 author_id = (select auth.uid()) and kind = 'comment' and private.staff(site_id)
 and exists(select 1 from public.report_entries e where e.id = entry_comments.entry_id
  and e.site_id = entry_comments.site_id and e.status in ('submitted','returned'))
);

-- ─── Follow-ups ("ต้องให้ออฟฟิศช่วย") ─────────────────────────────────────────
create table public.followups(
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.sites on delete cascade,
 entry_id uuid references public.report_entries on delete set null,
 title text not null check (length(trim(title)) between 1 and 500),
 status text not null default 'open' check (status in ('open','in_progress','closed')),
 assignee uuid references auth.users on delete set null,
 due_date date,
 created_by uuid not null default auth.uid() references auth.users,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 closed_at timestamptz
);
create index followups_site_status_idx on public.followups(site_id, status);
create index followups_entry_id_idx on public.followups(entry_id);
create index followups_assignee_idx on public.followups(assignee);
create index followups_created_by_idx on public.followups(created_by);

create function private.check_followup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'UPDATE' and (new.site_id <> old.site_id or new.created_by <> old.created_by
     or new.entry_id is distinct from old.entry_id) then
  raise exception 'immutable_field' using errcode = '42501';
 end if;
 if new.assignee is not null and not private.staff_of(new.site_id, new.assignee) then
  raise exception 'assignee_not_staff' using errcode = '23514';
 end if;
 if new.entry_id is not null and not exists(select 1 from public.report_entries e
     where e.id = new.entry_id and e.site_id = new.site_id) then
  raise exception 'entry_mismatch' using errcode = '23514';
 end if;
 new.updated_at := now();
 new.closed_at := case when new.status = 'closed' then coalesce(old.closed_at, now()) else null end;
 return new;
end $$;
revoke all on function private.check_followup() from public, anon, authenticated;
create trigger check_followup before insert or update on public.followups
 for each row execute function private.check_followup();

alter table public.followups enable row level security;
revoke all on public.followups from anon, authenticated;
grant all on public.followups to service_role;
grant select on public.followups to authenticated;
grant insert (id, site_id, entry_id, title, assignee, due_date) on public.followups to authenticated;
grant update (title, status, assignee, due_date) on public.followups to authenticated;
create policy followups_visible on public.followups for select to authenticated using (private.staff(site_id));
create policy followups_add on public.followups for insert to authenticated with check (
 created_by = (select auth.uid()) and status = 'open' and private.staff(site_id)
);
create policy followups_edit on public.followups for update to authenticated
 using (private.manages_site(site_id) or assignee = (select auth.uid()) or created_by = (select auth.uid()))
 with check (private.staff(site_id)
  and (private.manages_site(site_id) or assignee = (select auth.uid()) or created_by = (select auth.uid())));
create trigger audit_followups after insert or update on public.followups
 for each row execute function private.audit_access();

-- ─── Owners manage sites, covers and phases ─────────────────────────────────
-- The client picks the id: RETURNING cannot see a site the caller is only now allowed to see.
grant insert (id, name, org_id, project_id, cover_url) on public.sites to authenticated;
grant update (name, cover_url) on public.sites to authenticated;
create policy sites_create on public.sites for insert to authenticated with check (
 exists(select 1 from public.org_heads h where h.org_id = sites.org_id and h.user_id = (select auth.uid()))
 and (project_id is null or exists(select 1 from public.projects p where p.id = sites.project_id and p.org_id = sites.org_id))
);
create policy sites_manage on public.sites for update to authenticated
 using (private.manages_site(id)) with check (private.manages_site(id));
create trigger audit_sites after insert or update on public.sites
 for each row execute function private.audit_access();

grant insert (site_id, name, position, icon) on public.phases to authenticated;
grant update (name, position, closed_at, icon) on public.phases to authenticated;
create policy phases_create on public.phases for insert to authenticated with check (private.manages_site(site_id));
create policy phases_manage on public.phases for update to authenticated
 using (private.manages_site(site_id)) with check (private.manages_site(site_id));
create trigger audit_phases after insert or update on public.phases
 for each row execute function private.audit_access();

-- Covers uploaded by owners: <site>/<file> in a private bucket.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('site-covers', 'site-covers', false, 5242880, array['image/jpeg','image/png','image/webp']);
create function private.folder_site(name text) returns uuid language sql immutable set search_path='' as $$
 select case when split_part(name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(name, '/', 1)::uuid end
$$;
grant execute on function private.folder_site(text) to authenticated;
create policy cover_upload on storage.objects for insert to authenticated with check (
 bucket_id = 'site-covers' and private.manages_site(private.folder_site(name))
);
create policy cover_read on storage.objects for select to authenticated using (
 bucket_id = 'site-covers' and private.staff(private.folder_site(name))
);
create policy cover_remove on storage.objects for delete to authenticated using (
 bucket_id = 'site-covers' and private.manages_site(private.folder_site(name))
);

-- ─── RPCs ───────────────────────────────────────────────────────────────────
-- Submit or resubmit (after "returned") once the text and every photo are on the server.
create or replace function public.submit_entry(p_entry uuid) returns public.report_entries
language plpgsql security definer set search_path='' as $$
declare e public.report_entries; r public.daily_reports; total int; missing int; was text;
begin
 select * into e from public.report_entries where id = p_entry for update;
 if not found or e.author_id is distinct from (select auth.uid()) or not private.staff(e.site_id) then
  raise exception 'entry_not_found' using errcode = 'P0002';
 end if;
 if e.status = 'submitted' then return e; end if;
 was := e.status;
 if length(trim(e.description)) = 0 then raise exception 'description_required' using errcode = '23514'; end if;
 select count(*), count(*) filter (where not exists(
   select 1 from storage.objects o where o.bucket_id = 'report-files' and o.name = a.storage_path))
 into total, missing from public.attachments a where a.entry_id = e.id;
 if total = 0 then raise exception 'photo_required' using errcode = '23514'; end if;
 if missing > 0 then raise exception 'files_incomplete' using errcode = '23514'; end if;

 select * into r from public.daily_reports where id = e.report_id for update;
 if r.status = 'no_work' then raise exception 'report_mismatch' using errcode = '23514'; end if;

 update public.report_entries
 set status = 'submitted', submitted_at = now(), review_status = 'pending', reviewed_by = null, reviewed_at = null,
     phase_name = (select p.name from public.phases p where p.id = e.phase_id)
 where id = e.id returning * into e;

 if was = 'returned' then
  insert into public.entry_comments(entry_id, site_id, author_id, kind, body) values (e.id, e.site_id, (select auth.uid()), 'resubmitted', '');
  perform private.record_revision(r.id, r.site_id, 'resubmit');
 elsif r.status = 'open' then
  update public.daily_reports set status = 'submitted', submitted_at = now(), submitted_by = (select auth.uid())
  where id = r.id;
  perform private.record_revision(r.id, r.site_id, 'submit');
 else
  perform private.record_revision(r.id, r.site_id, 'add_entry');
 end if;
 return e;
end $$;

-- Site heads and org heads review submitted entries.
create function public.review_entry(p_entry uuid, p_action text, p_message text default null) returns public.report_entries
language plpgsql security definer set search_path='' as $$
declare e public.report_entries; msg text := trim(coalesce(p_message, ''));
begin
 select * into e from public.report_entries where id = p_entry for update;
 if not found or not private.manages_site(e.site_id) then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
 if p_action not in ('approved','needs_info','returned') then raise exception 'invalid_action' using errcode = '22023'; end if;
 if e.status <> 'submitted' then raise exception 'entry_not_submitted' using errcode = '23514'; end if;
 if p_action <> 'approved' and msg = '' then raise exception 'message_required' using errcode = '23514'; end if;
 if p_action = 'returned' then
  -- Keep the version as it was before the author edits it.
  perform private.record_revision(e.report_id, e.site_id, 'returned');
  update public.report_entries set status = 'returned', review_status = 'returned',
   reviewed_by = (select auth.uid()), reviewed_at = now() where id = e.id returning * into e;
 else
  update public.report_entries set review_status = p_action,
   reviewed_by = (select auth.uid()), reviewed_at = now() where id = e.id returning * into e;
 end if;
 insert into public.entry_comments(entry_id, site_id, author_id, kind, body)
 values (e.id, e.site_id, (select auth.uid()), p_action, msg);
 return e;
end $$;

revoke all on function public.submit_entry(uuid), public.review_entry(uuid, text, text) from public, anon;
grant execute on function public.submit_entry(uuid), public.review_entry(uuid, text, text) to authenticated;

-- People who work on a site, for choosing a follow-up owner (site_members is
-- otherwise visible only row-by-row to its own user).
create function public.site_staff(p_site uuid) returns table(user_id uuid, display_name text, role text)
language sql stable security definer set search_path='' as $$
 select distinct on (p.id) p.id, p.display_name, x.role
 from (
  select m.user_id, m.role from public.site_members m where m.site_id = p_site
  union all
  select h.user_id, 'chief' from public.org_heads h join public.sites s on s.org_id = h.org_id where s.id = p_site
 ) x join public.profiles p on p.id = x.user_id
 where private.staff(p_site)
 order by p.id, x.role
$$;
revoke all on function public.site_staff(uuid) from public, anon;
grant execute on function public.site_staff(uuid) to authenticated;
