import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { session, staffSite } from "@/lib/data";
import { isWorkDate, thaiDate } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Shell } from "../../../../_components/Shell";
import EntryForm, { type ServerEntry } from "./EntryForm";

export default async function NewEntry({ params, searchParams }: {
  params: Promise<{ siteId: string; date: string }>;
  searchParams: Promise<{ entry?: string }>;
}) {
  const [{ siteId, date }, { entry }] = await Promise.all([params, searchParams]);
  const site = await staffSite(siteId);
  if (!site || !isWorkDate(date)) notFound();
  const { db, user } = await session();
  const [phases, report] = await Promise.all([
    db.from("phases").select("id,name,icon").eq("site_id", siteId).is("closed_at", null).order("position"),
    db.from("daily_reports").select("status").eq("site_id", siteId).eq("work_date", date).maybeSingle(),
  ]);
  if (report.data?.status === "no_work") redirect(`/sites/${siteId}/${date}`);

  let initial: ServerEntry | null = null;
  let returnNote: string | undefined;
  if (entry && /^[0-9a-f-]{36}$/i.test(entry)) {
    const found = await db.from("report_entries")
      .select("id,status,phase_id,description,location,workers,materials,next_plan,author_id,attachments(id,storage_path)")
      .eq("id", entry).maybeSingle();
    if (found.data?.status === "submitted") redirect(`/sites/${siteId}/${date}`);
    if (found.data && found.data.author_id === user.id) initial = found.data;
    if (initial && found.data?.status === "returned") {
      const note = await db.from("entry_comments").select("body").eq("entry_id", entry).eq("kind", "returned")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      returnNote = note.data?.body;
    }
  }

  return (
    <Shell back={{ href: `/sites/${siteId}/${date}`, label: site.name }}>
      <div className="page-head">
        <p className="eyebrow">{site.name} · {thaiDate(date, "medium")}</p>
        <h1 className="page-title">{t("entry.title")}</h1>
      </div>
      <EntryForm userId={user.id} siteId={siteId} siteName={site.name} dateLabel={thaiDate(date, "medium")} date={date} phases={phases.data ?? []} initial={initial} returnNote={returnNote}
        entryId={entry && /^[0-9a-f-]{36}$/i.test(entry) ? entry : randomUUID()} />
    </Shell>
  );
}
