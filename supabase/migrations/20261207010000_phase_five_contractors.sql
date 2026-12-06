-- Phase 5 (2): the rest of team management and contractor updates.
--   * Chiefs invite other chiefs for their organisation and remove them (never
--     themselves, so an organisation keeps at least one chief).
--   * Managers close a contractor task: the contractor loses the task and its
--     files at once; it can be reopened.
--   * Chiefs create and rename projects.
--   * Contractors send updates (photos + text) on their open tasks. Site staff
--     accept one into today's report (it becomes a normal entry, see
--     app/sites/[siteId]/updates) or return it with a note.

-- ─── Chief invitations ───────────────────────────────────────────────────────
alter table private.invites alter column site_id drop not null;
alter table private.invites drop constraint invites_role_check;
alter table private.invites drop constraint invites_contractor_task;
alter table private.invites
  add column org_id uuid references public.organizations on delete cascade,
  add constraint invites_role_check check (role in ('foreman', 'site_head', 'contractor', 'chief')),
  add constraint invites_contractor_task check ((role = 'contractor') = (assignment_id is not null)),
  add constraint invites_place check ((role = 'chief') = (org_id is not null and site_id is null)
                                      and (role = 'chief' or site_id is not null));
create unique index invites_chief_once on private.invites (email, org_id) where org_id is not null;

create function private.heads_org(o uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.org_heads where org_id = o and user_id = (select auth.uid()))
$$;
revoke all on function private.heads_org(uuid) from public, anon;
grant execute on function private.heads_org(uuid) to authenticated;

create function public.invite_chief(p_org uuid, p_email text, p_lang text default 'th') returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email)); v_token text;
begin
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if not private.heads_org(p_org) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  delete from private.invites where email = v_email and org_id = p_org;
  insert into private.invites (email, org_id, role, expires_at, token_hash, lang, invited_by)
  values (v_email, p_org, 'chief', now() + interval '14 days', extensions.digest(v_token, 'sha256'),
          coalesce(p_lang, 'th'), (select auth.uid()));
  return v_token;
end $$;

create function public.remove_chief(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.heads_org(p_org) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'not_self' using errcode = '42501'; end if;
  delete from public.org_heads where org_id = p_org and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.cancel_invite(p_invite uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i private.invites;
begin
  select * into i from private.invites where id = p_invite;
  if not found or not (
       (i.role = 'chief' and private.heads_org(i.org_id))
    or (i.site_id is not null and private.heads_site(i.site_id))
    or (i.role = 'contractor' and private.manages_site(i.site_id))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from private.invites where id = p_invite;
end $$;

drop function public.site_team(uuid);
create function public.site_team(p_site uuid)
returns table (kind text, id uuid, email text, display_name text, role text, task_id uuid, task text, expires_at timestamptz, lang text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.manages_site(p_site) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query
    select 'member', m.user_id, u.email::text, p.display_name, m.role, null::uuid, null::text, null::timestamptz, null::text
      from public.site_members m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id
     where m.site_id = p_site
    union all
    select 'chief', h.user_id, u.email::text, p.display_name, 'chief', null, null, null, null
      from public.org_heads h join public.sites s on s.org_id = h.org_id
      join auth.users u on u.id = h.user_id left join public.profiles p on p.id = h.user_id
     where s.id = p_site
    union all
    select 'invite', i.id, i.email, null, i.role, i.assignment_id, a.title, i.expires_at, i.lang
      from private.invites i left join public.assignments a on a.id = i.assignment_id
     where i.expires_at > now()
       and (i.site_id = p_site or i.org_id = (select st.org_id from public.sites st where st.id = p_site));
end $$;
revoke all on function public.site_team(uuid) from public, anon;
grant execute on function public.site_team(uuid) to authenticated;

drop function public.invite_by_token(text);
create function public.invite_by_token(p_token text)
returns table (email text, site_name text, role text, task text, lang text, expired boolean)
language sql stable security definer set search_path = '' as $$
  select i.email, coalesce(s.name, o.name), i.role, a.title, i.lang, i.expires_at <= now()
    from private.invites i
    left join public.sites s on s.id = i.site_id
    left join public.organizations o on o.id = i.org_id
    left join public.assignments a on a.id = i.assignment_id
   where i.token_hash = extensions.digest(p_token, 'sha256')
$$;
revoke all on function public.invite_by_token(text) from public, anon, authenticated;
grant execute on function public.invite_by_token(text) to service_role;

create or replace function public.accept_invites() returns void language plpgsql security definer set search_path = '' as $$
declare address text;
begin
  select lower(email) into address from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if address is null then return; end if;
  with claimed as (
    delete from private.invites where email = address and expires_at > now() and role in ('foreman', 'site_head')
    returning site_id, role)
  insert into public.site_members (user_id, site_id, role) select auth.uid(), site_id, role from claimed
  on conflict do nothing;
  with claimed as (
    delete from private.invites where email = address and expires_at > now() and role = 'chief'
    returning org_id)
  insert into public.org_heads (user_id, org_id) select auth.uid(), org_id from claimed
  on conflict do nothing;
  with claimed as (
    delete from private.invites where email = address and expires_at > now() and role = 'contractor'
    returning assignment_id)
  update public.assignments a set contractor_id = auth.uid()
    from claimed c where a.id = c.assignment_id and a.contractor_id is null and a.closed_at is null;
end $$;

revoke all on function public.invite_chief(uuid, text, text), public.remove_chief(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_chief(uuid, text, text), public.remove_chief(uuid, uuid) to authenticated;

-- ─── Closing tasks ───────────────────────────────────────────────────────────
-- (accept_invites above refers to closed_at; plpgsql resolves it at run time.)
alter table public.assignments add column closed_at timestamptz;
grant update (closed_at) on public.assignments to authenticated;
drop policy tasks_visible on public.assignments;
create policy tasks_visible on public.assignments for select to authenticated using (
  private.staff(site_id) or (contractor_id = (select auth.uid()) and closed_at is null));
create or replace function private.can_see_site(s uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.staff(s) or exists(select 1 from public.assignments
                                    where site_id = s and contractor_id = auth.uid() and closed_at is null)
$$;
-- A contractor's own open task (used by the update policies below).
create function private.works_on(a uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.assignments where id = a and contractor_id = (select auth.uid()) and closed_at is null)
$$;
revoke all on function private.works_on(uuid) from public, anon;
grant execute on function private.works_on(uuid) to authenticated;

-- ─── Projects ────────────────────────────────────────────────────────────────
grant insert (id, org_id, name), update (name) on public.projects to authenticated;
create policy projects_create on public.projects for insert to authenticated with check (private.heads_org(org_id));
create policy projects_manage on public.projects for update to authenticated
  using (private.heads_org(org_id)) with check (private.heads_org(org_id));
create trigger audit_projects after insert or update on public.projects
  for each row execute function private.audit_access();

-- ─── Contractor updates ──────────────────────────────────────────────────────
create table public.task_updates (
  id uuid primary key,
  assignment_id uuid not null references public.assignments on delete cascade,
  site_id uuid not null references public.sites,
  author_id uuid not null default auth.uid() references auth.users,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  status text not null default 'draft' check (status in ('draft', 'pending', 'accepted', 'returned')),
  review_note text check (char_length(review_note) <= 1000),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  entry_id uuid references public.report_entries on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index task_updates_assignment_idx on public.task_updates (assignment_id);
create index task_updates_site_status_idx on public.task_updates (site_id, status);
create index task_updates_author_idx on public.task_updates (author_id);

create table public.task_files (
  id uuid primary key,
  update_id uuid not null references public.task_updates on delete cascade,
  assignment_id uuid not null references public.assignments on delete cascade,
  storage_path text generated always as (assignment_id::text || '/' || update_id::text || '/' || id::text) stored unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  byte_size int check (byte_size between 1 and 15728640),
  added_at timestamptz not null default now()
);
create index task_files_update_idx on public.task_files (update_id);

-- site_id always matches the task; ids never move.
create function private.task_update_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.id <> old.id or new.assignment_id <> old.assignment_id or new.author_id <> old.author_id) then
    raise exception 'immutable' using errcode = '42501';
  end if;
  select site_id into new.site_id from public.assignments where id = new.assignment_id;
  return new;
end $$;
create trigger task_updates_guard before insert or update on public.task_updates
  for each row execute function private.task_update_guard();

alter table public.task_updates enable row level security;
alter table public.task_files enable row level security;
revoke all on public.task_updates, public.task_files from anon, authenticated;
grant all on public.task_updates, public.task_files to service_role;
grant select on public.task_updates, public.task_files to authenticated;
grant insert (id, assignment_id, body) on public.task_updates to authenticated;
grant update (body) on public.task_updates to authenticated;
grant delete on public.task_updates, public.task_files to authenticated;
grant insert (id, update_id, assignment_id, mime_type, byte_size) on public.task_files to authenticated;

create policy updates_visible on public.task_updates for select to authenticated using (
  private.staff(site_id) or (author_id = (select auth.uid()) and private.works_on(assignment_id)));
create policy updates_add on public.task_updates for insert to authenticated with check (
  author_id = (select auth.uid()) and status = 'draft' and private.works_on(assignment_id));
create policy updates_edit on public.task_updates for update to authenticated
  using (author_id = (select auth.uid()) and status in ('draft', 'returned') and private.works_on(assignment_id))
  with check (author_id = (select auth.uid()) and private.works_on(assignment_id));
create policy updates_discard on public.task_updates for delete to authenticated
  using (author_id = (select auth.uid()) and status = 'draft' and private.works_on(assignment_id));

create policy task_files_visible on public.task_files for select to authenticated using (
  exists(select 1 from public.task_updates u where u.id = task_files.update_id));
create policy task_files_add on public.task_files for insert to authenticated with check (
  exists(select 1 from public.task_updates u where u.id = task_files.update_id and u.assignment_id = task_files.assignment_id
         and u.author_id = (select auth.uid()) and u.status in ('draft', 'returned') and private.works_on(u.assignment_id)));
create policy task_files_remove on public.task_files for delete to authenticated using (
  exists(select 1 from public.task_updates u where u.id = task_files.update_id
         and u.author_id = (select auth.uid()) and u.status in ('draft', 'returned') and private.works_on(u.assignment_id)));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-files', 'task-files', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
-- Path: <assignment>/<update>/<file>; a file row must exist first.
create policy task_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'task-files' and exists(select 1 from public.task_files f where f.storage_path = objects.name
    and exists(select 1 from public.task_updates u where u.id = f.update_id and u.author_id = (select auth.uid())
               and u.status in ('draft', 'returned') and private.works_on(u.assignment_id))));
create policy task_read on storage.objects for select to authenticated using (
  bucket_id = 'task-files' and exists(select 1 from public.task_files f where f.storage_path = objects.name));
create policy task_remove on storage.objects for delete to authenticated using (
  bucket_id = 'task-files' and exists(select 1 from public.task_files f where f.storage_path = objects.name
    and exists(select 1 from public.task_updates u where u.id = f.update_id and u.author_id = (select auth.uid())
               and u.status in ('draft', 'returned'))));

-- Contractor sends a draft (or a returned update after fixing it) for review.
create function public.send_task_update(p_update uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.task_updates;
begin
  select * into u from public.task_updates where id = p_update for update;
  if not found or u.author_id <> (select auth.uid()) or not private.works_on(u.assignment_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if u.status not in ('draft', 'returned') then return; end if;
  if not exists(select 1 from public.task_files where update_id = p_update) then
    raise exception 'photo_required' using errcode = '23514';
  end if;
  update public.task_updates set status = 'pending', sent_at = now(), review_note = null where id = p_update;
end $$;

-- Site staff close the review: accepted (with the entry it became) or returned with a note.
create function public.review_task_update(p_update uuid, p_action text, p_note text default null, p_entry uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.task_updates;
begin
  select * into u from public.task_updates where id = p_update for update;
  if not found or not private.staff(u.site_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if u.status <> 'pending' then raise exception 'not_pending' using errcode = '55000'; end if;
  if p_action = 'accepted' then
    if not exists(select 1 from public.report_entries e where e.id = p_entry and e.site_id = u.site_id and e.status = 'submitted') then
      raise exception 'entry_required' using errcode = '23514';
    end if;
  elsif p_action = 'returned' then
    if char_length(trim(coalesce(p_note, ''))) = 0 then raise exception 'note_required' using errcode = '23514'; end if;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  update public.task_updates
     set status = p_action, review_note = nullif(trim(p_note), ''), reviewed_by = (select auth.uid()), reviewed_at = now(),
         entry_id = case when p_action = 'accepted' then p_entry end
   where id = p_update;
end $$;

revoke all on function public.send_task_update(uuid), public.review_task_update(uuid, text, text, uuid) from public, anon;
grant execute on function public.send_task_update(uuid), public.review_task_update(uuid, text, text, uuid) to authenticated;
create trigger audit_task_updates after update of status on public.task_updates
  for each row execute function private.audit_access();
