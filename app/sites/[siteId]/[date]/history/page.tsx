import Link from "next/link";
import { notFound } from "next/navigation";
import { namesOf, session, staffSite } from "@/lib/data";
import { type MessageKey } from "@/lib/i18n";
import { getFmt, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { EntryCard, type CardEntry } from "../../../../_components/EntryCard";
import { Empty, Shell } from "../../../../_components/Shell";

type SnapEntry = Omit<CardEntry, "attachments"> & { phase_id: string; author_id: string; attachments: string[] };

// Every submitted version of the day's report, newest first; ?rev=n opens one.
export default async function RevisionsPage({ params, searchParams }: {
  params: Promise<{ siteId: string; date: string }>;
  searchParams: Promise<{ rev?: string }>;
}) {
  const t = await getT();
  const fmt = await getFmt();
  const [{ siteId, date }, { rev }] = await Promise.all([params, searchParams]);
  const site = await staffSite(siteId);
  if (!site || !/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const { db } = await session();
  const report = await db.from("daily_reports").select("id").eq("site_id", siteId).eq("work_date", date).maybeSingle();
  if (!report.data) notFound();
  const [revisions, phases] = await Promise.all([
    db.from("report_revisions").select("revision,reason,actor,created_at,snapshot")
      .eq("report_id", report.data.id).order("revision", { ascending: false }),
    db.from("phases").select("id,icon").eq("site_id", siteId),
  ]);
  const list = revisions.data ?? [];
  const names = await namesOf([...list.map((r) => r.actor),
    ...list.flatMap((r) => (r.snapshot.entries as SnapEntry[]).map((e) => e.author_id))]);
  const iconOf = new Map((phases.data ?? []).map((p) => [p.id, p.icon]));
  const open = list.find((r) => String(r.revision) === rev);
  const base = `/sites/${siteId}/${date}`;

  let existing = new Set<string>();
  if (open) {
    const ids = (open.snapshot.entries as SnapEntry[]).flatMap((e) => e.attachments);
    if (ids.length) existing = new Set(((await db.from("attachments").select("id").in("id", ids)).data ?? []).map((a) => a.id));
  }

  return (
    <Shell back={{ href: open ? base + "/history" : base, label: open ? t("revision.title") : fmt.date(date, "medium") }}>
      <div className="page-head">
        <p className="eyebrow">{site.name} · {fmt.date(date, "medium")}</p>
        <h1 className="page-title">
          {open ? t("revision.number", { n: open.revision }) : t("revision.title")}
        </h1>
        {open && (
          <p className="muted">
            {t(("revision.reason." + open.reason) as MessageKey)} · {names.get(open.actor) ?? ""} · {fmt.time(open.created_at)}
          </p>
        )}
      </div>

      {!open && !list.length && <Empty icon="history" title={t("revision.empty")} />}
      {!open && (
        <div className="section">
          {list.map((r) => (
            <Link key={r.revision} className="link-row" href={`${base}/history?rev=${r.revision}`}>
              <span className="section" style={{ gap: 2 }}>
                <strong>{t("revision.number", { n: r.revision })} · {t(("revision.reason." + r.reason) as MessageKey)}</strong>
                <span className="muted">
                  {[names.get(r.actor), fmt.date(r.created_at.slice(0, 10), "medium"), fmt.time(r.created_at),
                    t("report.entryCount", { n: (r.snapshot.entries as SnapEntry[]).length })].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="row muted">{t("revision.view")}<Icon className="chev" name="chevron" /></span>
            </Link>
          ))}
        </div>
      )}

      {open && (
        <div className="section">
          {(open.snapshot.entries as SnapEntry[]).map((e) => (
            <EntryCard key={e.id} phaseName={e.phase_name ?? ""} icon={iconOf.get(e.phase_id)} author={names.get(e.author_id)}
              entry={{ ...e, attachments: e.attachments.map((id) => ({ id })) }} photoMissing={(id) => !existing.has(id)} />
          ))}
        </div>
      )}
    </Shell>
  );
}
