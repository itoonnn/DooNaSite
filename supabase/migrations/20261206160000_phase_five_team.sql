-- Phase 5: the team is managed in the app instead of by scripts.
--   * Chiefs invite foremen and site heads; chiefs and site heads invite a
--     contractor to one task. An invite is a row plus a link token that the
--     inviter shares (LINE, SMS); only the token's hash is stored.
--   * Opening the link creates the account for the invited address (the token
--     stands in for the confirmation email, see app/auth/join) and the usual
--     accept_invites() turns the invite into a membership or an assignment.
--   * Chiefs change roles and remove members; managers add tasks and remove a
--     contractor from a task. Every change stays in private.access_history.
create extension if not exists pgcrypto with schema extensions;

alter table private.invites drop constraint invites_pkey;
alter table private.invites drop constraint invites_role_check;
alter table private.invites
  add column id uuid not null default gen_random_uuid() primary key,
  add column assignment_id uuid references public.assignments on delete cascade,
  add column token_hash bytea unique,
  add column lang text not null default 'th' check (lang in ('th', 'en', 'km', 'my', 'lo')),
  add column invited_by uuid references auth.users on delete set null,
  add column created_at timestamptz not null default now(),
  add constraint invites_role_check check (role in ('foreman', 'site_head', 'contractor')),
  add constraint invites_contractor_task check ((role = 'contractor') = (assignment_id is not null));
create unique index invites_member_once on private.invites (email, site_id) where assignment_id is null;
create unique index invites_task_once on private.invites (email, assignment_id) where assignment_id is not null;
create index invites_site_idx on private.invites (site_id);
create trigger audit_invites after insert or update or delete on private.invites
  for each row execute function private.audit_access();

create function private.heads_site(s uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.org_heads h join public.sites t on t.org_id = h.org_id
                where t.id = s and h.user_id = (select auth.uid()))
$$;
revoke all on function private.heads_site(uuid) from public, anon;
grant execute on function private.heads_site(uuid) to authenticated;

-- Returns the link token once; it cannot be read back later (a new one can be made).
create function public.invite_member(p_site uuid, p_email text, p_role text, p_assignment uuid default null, p_lang text default 'th')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(p_email));
  v_token text;
begin
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if p_role in ('foreman', 'site_head') then
    if p_assignment is not null or not private.heads_site(p_site) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  elsif p_role = 'contractor' then
    if p_assignment is null or not private.manages_site(p_site)
       or not exists(select 1 from public.assignments where id = p_assignment and site_id = p_site) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if exists(select 1 from public.assignments where id = p_assignment and contractor_id is not null) then
      raise exception 'task_taken' using errcode = '23505';
    end if;
  else
    raise exception 'invalid_role' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  -- A new invite for the same place replaces the old one (and its link).
  delete from private.invites
   where email = v_email and site_id = p_site and assignment_id is not distinct from p_assignment;
  insert into private.invites (email, site_id, role, assignment_id, expires_at, token_hash, lang, invited_by)
  values (v_email, p_site, p_role, p_assignment, now() + interval '14 days',
          extensions.digest(v_token, 'sha256'), coalesce(p_lang, 'th'), (select auth.uid()));
  return v_token;
end $$;

create function public.cancel_invite(p_invite uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i private.invites;
begin
  select * into i from private.invites where id = p_invite;
  if not found or not (private.heads_site(i.site_id) or (i.role = 'contractor' and private.manages_site(i.site_id))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from private.invites where id = p_invite;
end $$;

-- Members, chiefs and open invites of one site, for its managers.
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
     where i.site_id = p_site and i.expires_at > now();
end $$;

create function public.set_member_role(p_site uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.heads_site(p_site) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_role not in ('foreman', 'site_head') then raise exception 'invalid_role' using errcode = '22023'; end if;
  update public.site_members set role = p_role where site_id = p_site and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
end $$;

create function public.remove_member(p_site uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.heads_site(p_site) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.site_members where site_id = p_site and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Open follow-ups assigned to them go back to the managers' queue.
  update public.followups set assignee = null where site_id = p_site and assignee = p_user and status <> 'closed';
end $$;

create function public.remove_contractor(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  select site_id into s from public.assignments where id = p_assignment;
  if s is null or not private.manages_site(s) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.assignments set contractor_id = null where id = p_assignment;
end $$;

-- The join page (server, service role) reads an invite by its link token.
create function public.invite_by_token(p_token text)
returns table (email text, site_name text, role text, task text, lang text, expired boolean)
language sql stable security definer set search_path = '' as $$
  select i.email, s.name, i.role, a.title, i.lang, i.expires_at <= now()
    from private.invites i join public.sites s on s.id = i.site_id
    left join public.assignments a on a.id = i.assignment_id
   where i.token_hash = extensions.digest(p_token, 'sha256')
$$;

create or replace function public.accept_invites() returns void language plpgsql security definer set search_path = '' as $$
declare address text;
begin
  select lower(email) into address from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if address is null then return; end if;
  with claimed as (
    delete from private.invites where email = address and expires_at > now() and assignment_id is null
    returning site_id, role)
  insert into public.site_members (user_id, site_id, role) select auth.uid(), site_id, role from claimed
  on conflict do nothing;
  with claimed as (
    delete from private.invites where email = address and expires_at > now() and assignment_id is not null
    returning assignment_id)
  update public.assignments a set contractor_id = auth.uid()
    from claimed c where a.id = c.assignment_id and a.contractor_id is null;
end $$;

revoke all on function public.invite_member(uuid, text, text, uuid, text), public.cancel_invite(uuid),
  public.site_team(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.remove_contractor(uuid), public.invite_by_token(text) from public, anon, authenticated;
grant execute on function public.invite_member(uuid, text, text, uuid, text), public.cancel_invite(uuid),
  public.site_team(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.remove_contractor(uuid) to authenticated;
grant execute on function public.invite_by_token(text) to service_role;

-- Managers add tasks for contractors (renaming already exists).
alter table public.assignments add constraint assignments_title_len check (char_length(title) between 1 and 200) not valid;
grant insert (id, site_id, title) on public.assignments to authenticated;
create policy tasks_create on public.assignments for insert to authenticated with check (private.manages_site(site_id));
