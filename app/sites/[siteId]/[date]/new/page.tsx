import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { session, staffSite } from "@/lib/data";
import { isWorkDate } from "@/lib/dates";
import { isLang } from "@/lib/i18n";
import { getFmt, getLang, getT } from "@/lib/lang";
import { phaseLabel } from "@/lib/phases";
import { translationEnabled } from "@/lib/translate";
import { Shell } from "../../../../_components/Shell";
import EntryForm, { type ServerEntry } from "./EntryForm";

export default async function NewEntry({ params, searchParams }: {
  params: Promise<{ siteId: string; date: string }>;
  searchParams: Promise<{ entry?: string }>;
}) {
  const t = await getT();
  const fmt = await getFmt();
  const lang = await getLang();
  const [{ siteId, date }, { entry }] = await Promise.all([params, searchParams]);
  const site = await staffSite(siteId);
  if (!site || !isWorkDate(date)) notFound();
  const { db, user } = await session();
  const [phases, report, profile] = await Promise.all([
    db.from("phases").select("id,name,icon,name_i18n").eq("site_id", siteId).is("closed_at", null).order("position"),
    db.from("daily_reports").select("status").eq("site_id", siteId).eq("work_date", date).maybeSingle(),
    db.from("profiles").select("review_lang").eq("id", user.id).maybeSingle(),
  ]);
  if (report.data?.status === "no_work") redirect(`/sites/${siteId}/${date}`);

  let initial: ServerEntry | null = null;
  let returnNote: string | undefined;
  if (entry && /^[0-9a-f-]{36}$/i.test(entry)) {
    const found = await db.from("report_entries")
      .select("id,status,updated_at,phase_id,description,location,workers,materials,next_plan,author_id,source_lang,source_text,attachments(id,storage_path)")
      .eq("id", entry).maybeSingle();
    if (found.data?.status === "submitted") redirect(`/sites/${siteId}/${date}`);
    if (found.data && found.data.author_id === user.id) initial = found.data;
    if (initial && found.data?.status === "returned") {
      // The reason in the author's language when a translation was stored.
      const note = await db.from("entry_comments").select("body,body_tr,tr_lang").eq("entry_id", entry).eq("kind", "returned")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      returnNote = note.data ? (note.data.tr_lang === lang && note.data.body_tr ? note.data.body_tr : note.data.body) : undefined;
    }
  }
  const reviewLang = isLang(profile.data?.review_lang) ? profile.data.review_lang : lang;

  return (
    <Shell back={{ href: `/sites/${siteId}/${date}`, label: site.name }}>
      <div className="page-head">
        <p className="eyebrow">{site.name} · {fmt.date(date, "medium")}</p>
        <h1 className="page-title">{t("entry.title")}</h1>
      </div>
      <EntryForm userId={user.id} siteId={siteId} siteName={site.name} dateLabel={fmt.date(date, "medium")} date={date}
        phases={(phases.data ?? []).map((p) => ({ id: p.id, icon: p.icon, name: phaseLabel(p, lang) }))}
        initial={initial} returnNote={returnNote} lang={lang} reviewLang={reviewLang}
        multilingual={translationEnabled()}
        entryId={entry && /^[0-9a-f-]{36}$/i.test(entry) ? entry : randomUUID()} />
    </Shell>
  );
}
