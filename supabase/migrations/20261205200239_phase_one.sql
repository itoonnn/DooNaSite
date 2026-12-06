create table public.organizations(id uuid primary key default gen_random_uuid(), name text not null);
create table public.sites(id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations, name text not null);
create table public.org_heads(user_id uuid references auth.users on delete cascade, org_id uuid references public.organizations, primary key(user_id,org_id));
create table public.site_members(user_id uuid references auth.users on delete cascade, site_id uuid references public.sites, role text not null check(role in ('foreman','site_head')), primary key(user_id,site_id));
create table public.assignments(id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites, title text not null, contractor_id uuid references auth.users on delete set null);
create schema if not exists private;
create table private.access_history(at timestamptz not null default now(), actor uuid, operation text, relation text, previous jsonb, current_value jsonb);
create function private.audit_access() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.access_history(actor,operation,relation,previous,current_value) values(auth.uid(),tg_op,tg_table_name,to_jsonb(old),to_jsonb(new));
 return null;
end $$;
create trigger audit_heads after insert or update or delete on public.org_heads for each row execute function private.audit_access();
create trigger audit_members after insert or update or delete on public.site_members for each row execute function private.audit_access();
create trigger audit_assignments after insert or update or delete on public.assignments for each row execute function private.audit_access();

-- Narrow helpers use the caller's identity and avoid recursive policies through sites.
grant usage on schema private to authenticated;
create function private.staff(s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_members where site_id=s and user_id=auth.uid())
 or exists(select 1 from public.org_heads h join public.sites t on t.org_id=h.org_id where t.id=s and h.user_id=auth.uid())
$$;
create function private.can_see_site(s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.staff(s) or exists(select 1 from public.assignments where site_id=s and contractor_id=auth.uid())
$$;
revoke all on all functions in schema private from public, anon;
grant execute on function private.staff(uuid), private.can_see_site(uuid) to authenticated;
alter table public.organizations enable row level security;
alter table public.sites enable row level security;
alter table public.org_heads enable row level security;
alter table public.site_members enable row level security;
alter table public.assignments enable row level security;
revoke all on public.organizations,public.sites,public.org_heads,public.site_members,public.assignments from anon, authenticated;
grant select on public.organizations,public.sites,public.org_heads,public.site_members,public.assignments to authenticated;
grant all on public.organizations,public.sites,public.org_heads,public.site_members,public.assignments to service_role;
create policy own_heads on public.org_heads for select to authenticated using(user_id=(select auth.uid()));
create policy own_roles on public.site_members for select to authenticated using(user_id=(select auth.uid()));
create policy sites_visible on public.sites for select to authenticated using(private.can_see_site(id));
create policy org_visible on public.organizations for select to authenticated using(exists(select 1 from public.sites s where s.org_id=organizations.id) or exists(select 1 from public.org_heads h where h.org_id=organizations.id));
create policy tasks_visible on public.assignments for select to authenticated using(private.staff(site_id) or contractor_id=(select auth.uid()));
grant update(title) on public.assignments to authenticated;
create policy manage_title on public.assignments for update to authenticated using(
 exists(select 1 from public.site_members m where m.site_id=assignments.site_id and m.role='site_head')
 or exists(select 1 from public.sites s join public.org_heads h on h.org_id=s.org_id where s.id=assignments.site_id)
);
insert into storage.buckets(id,name,public) values('work-files','work-files',false);
create policy private_download on storage.objects for select to authenticated using(
 bucket_id='work-files' and storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info'])
 and exists(select 1 from public.assignments a where a.id::text=(storage.foldername(name))[1])
);

-- Admin prepares grants for a confirmed address. Claim is atomic and repeatable.
create table private.invites(email text not null check(email=lower(trim(email))), site_id uuid not null references public.sites,
 role text not null check(role in ('foreman','site_head')), expires_at timestamptz not null, primary key(email,site_id));
create function public.accept_invites() returns void language plpgsql security definer set search_path='' as $$
declare address text;
begin
 select lower(email) into address from auth.users where id=auth.uid() and email_confirmed_at is not null;
 with claimed as (delete from private.invites where email=address and expires_at>now() returning site_id,role)
 insert into public.site_members(user_id,site_id,role) select auth.uid(),site_id,role from claimed on conflict do nothing;
end $$;
revoke all on function public.accept_invites() from public,anon;
grant execute on function public.accept_invites() to authenticated;
