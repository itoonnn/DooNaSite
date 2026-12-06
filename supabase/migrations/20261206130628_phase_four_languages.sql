-- Phase 4: five languages. The office report stays Thai (report_entries.description);
-- the author's original text and language are kept beside it, together with a
-- back-translation tied to the exact Thai text it was made from.

-- ─── People's languages ─────────────────────────────────────────────────────
alter table public.profiles
 add column ui_lang text not null default 'th' check (ui_lang in ('th','en','km','my','lo')),
 add column review_lang text check (review_lang in ('th','en','km','my','lo'));
grant update (display_name, ui_lang, review_lang) on public.profiles to authenticated;

-- ─── Original, Thai and back-translation on entries ─────────────────────────
alter table public.report_entries
 add column source_lang text not null default 'th' check (source_lang in ('th','en','km','my','lo')),
 add column source_text text check (length(source_text) <= 4000),
 add column translation_status text not null default 'not_needed'
  check (translation_status in ('not_needed','translated','failed')),
 add column back_lang text check (back_lang in ('th','en','km','my','lo')),
 add column back_text text check (length(back_text) <= 6000),
 add column back_of text check (length(back_of) <= 4000);
alter table public.report_entries add constraint report_entries_translation_check
 check (source_lang = 'th' or translation_status <> 'not_needed');
grant insert (source_lang, source_text, translation_status, back_lang, back_text, back_of) on public.report_entries to authenticated;
grant update (source_lang, source_text, translation_status, back_lang, back_text, back_of) on public.report_entries to authenticated;

-- ─── Messages carry their language and a translation for the recipient ─────
alter table public.entry_comments
 add column body_lang text not null default 'th' check (body_lang in ('th','en','km','my','lo')),
 add column body_tr text check (length(body_tr) <= 4000),
 add column tr_lang text check (tr_lang in ('th','en','km','my','lo'));
grant insert (body_lang, body_tr, tr_lang) on public.entry_comments to authenticated;

-- ─── Phase names in other languages (owner-set; standard phases prefilled) ─
alter table public.phases add column name_i18n jsonb not null default '{}'::jsonb
 check (jsonb_typeof(name_i18n) = 'object');
grant insert (name_i18n) on public.phases to authenticated;
grant update (name_i18n) on public.phases to authenticated;

-- ─── RPCs ───────────────────────────────────────────────────────────────────
-- Submit/resubmit. A translated entry may only be sent with the back-translation
-- made from the current Thai text; an untranslatable one is sent as "failed" and
-- waits for a reviewer who understands the original language.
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
 if e.translation_status = 'translated' and e.back_of is distinct from e.description then
  raise exception 'translation_stale' using errcode = '23514';
 end if;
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

-- Review with the message's language and an optional translation for the author.
drop function public.review_entry(uuid, text, text);
create function public.review_entry(p_entry uuid, p_action text, p_message text default null,
  p_lang text default 'th', p_tr text default null, p_tr_lang text default null) returns public.report_entries
language plpgsql security definer set search_path='' as $$
declare e public.report_entries; msg text := trim(coalesce(p_message, ''));
begin
 select * into e from public.report_entries where id = p_entry for update;
 if not found or not private.manages_site(e.site_id) then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
 if p_action not in ('approved','needs_info','returned') then raise exception 'invalid_action' using errcode = '22023'; end if;
 if e.status <> 'submitted' then raise exception 'entry_not_submitted' using errcode = '23514'; end if;
 if p_action <> 'approved' and msg = '' then raise exception 'message_required' using errcode = '23514'; end if;
 if p_action = 'returned' then
  perform private.record_revision(e.report_id, e.site_id, 'returned');
  update public.report_entries set status = 'returned', review_status = 'returned',
   reviewed_by = (select auth.uid()), reviewed_at = now() where id = e.id returning * into e;
 else
  update public.report_entries set review_status = p_action,
   reviewed_by = (select auth.uid()), reviewed_at = now() where id = e.id returning * into e;
 end if;
 insert into public.entry_comments(entry_id, site_id, author_id, kind, body, body_lang, body_tr, tr_lang)
 values (e.id, e.site_id, (select auth.uid()), p_action, msg, coalesce(p_lang, 'th'),
   nullif(trim(coalesce(p_tr, '')), ''), case when nullif(trim(coalesce(p_tr, '')), '') is null then null else p_tr_lang end);
 return e;
end $$;

revoke all on function public.submit_entry(uuid), public.review_entry(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.submit_entry(uuid), public.review_entry(uuid, text, text, text, text, text) to authenticated;
