-- Run on the local fixture database after seed. Rollback restores both grants.
-- Revoking a site membership or an org head must leave a DELETE row in
-- private.access_history with the removed grant, and close access at once.
begin;

delete from public.site_members
 where user_id=(select id from auth.users where email='phase1-foreman@example.test')
   and site_id='10000000-0000-4000-8000-000000000003';
delete from public.org_heads
 where user_id=(select id from auth.users where email='phase1-chief@example.test')
   and org_id='10000000-0000-4000-8000-000000000001';
do $$begin
 if (select count(*) from private.access_history where at=now() and operation='DELETE' and relation='site_members'
     and previous->>'site_id'='10000000-0000-4000-8000-000000000003'
     and previous->>'user_id'=(select id::text from auth.users where email='phase1-foreman@example.test')
     and current_value is null) <> 1 then raise exception 'Membership revocation not audited'; end if;
 if (select count(*) from private.access_history where at=now() and operation='DELETE' and relation='org_heads'
     and previous->>'org_id'='10000000-0000-4000-8000-000000000001'
     and previous->>'user_id'=(select id::text from auth.users where email='phase1-chief@example.test')
     and current_value is null) <> 1 then raise exception 'Org head revocation not audited'; end if;
 if (select count(*) from private.access_history where at=now())<>2 then raise exception 'Unexpected audit rows'; end if;
end$$;
-- The revoked accounts see nothing, and cannot read or write the history.
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='phase1-foreman@example.test'),true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.assignments) then raise exception 'Revoked foreman still sees work'; end if;
end$$;
reset role;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='phase1-chief@example.test'),true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.sites) then raise exception 'Revoked chief still sees sites'; end if;
 begin
  perform 1 from private.access_history;
  raise exception 'Access history readable by authenticated';
 exception when insufficient_privilege then null;
 end;
end$$;
reset role;
rollback;
