-- One-step sending: the first submitted entry of the day marks the site's
-- report as submitted; later entries are added to it and recorded as a new
-- revision. submit_report stays for callers that still use it.
create or replace function public.submit_entry(p_entry uuid) returns public.report_entries
language plpgsql security definer set search_path='' as $$
declare e public.report_entries; r public.daily_reports; total int; missing int;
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

 select * into r from public.daily_reports where id = e.report_id for update;
 if r.status = 'no_work' then raise exception 'report_mismatch' using errcode = '23514'; end if;

 update public.report_entries
 set status = 'submitted', submitted_at = now(),
     phase_name = (select p.name from public.phases p where p.id = e.phase_id)
 where id = e.id returning * into e;

 if r.status = 'open' then
  update public.daily_reports set status = 'submitted', submitted_at = now(), submitted_by = (select auth.uid())
  where id = r.id;
  perform private.record_revision(r.id, r.site_id, 'submit');
 else
  perform private.record_revision(r.id, r.site_id, 'add_entry');
 end if;
 return e;
end $$;

revoke all on function public.submit_entry(uuid) from public, anon;
grant execute on function public.submit_entry(uuid) to authenticated;
