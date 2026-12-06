-- Run on the local fixture database after seed. Rollback restores both accounts.
begin;
insert into private.invites(email,site_id,role,expires_at)
values ('phase1-waiting@example.test','10000000-0000-4000-8000-000000000003','foreman',now()+interval '1 day');
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='phase1-contractor@example.test'),true);
set local role authenticated;
select public.accept_invites();
reset role;
do $$begin
 if not exists(select 1 from private.invites where email='phase1-waiting@example.test') then raise exception 'Wrong account consumed invitation'; end if;
end$$;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='phase1-waiting@example.test'),true);
set local role authenticated;
select public.accept_invites();
select public.accept_invites();
do $$begin
 if (select count(*) from public.site_members where site_id='10000000-0000-4000-8000-000000000003')<>1 then raise exception 'Invitation grant missing'; end if;
end$$;
reset role;
do $$begin
 if exists(select 1 from private.invites where email='phase1-waiting@example.test') then raise exception 'Invitation was not consumed'; end if;
end$$;
rollback;
