import Link from "next/link";
import { session, staffSites } from "@/lib/data";
import { bkkDate, shiftDate } from "@/lib/dates";
import { getFmt, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Empty, Shell, Status, type ReportState } from "../_components/Shell";
import { SiteCover } from "../_components/SiteCover";

const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Past reports by site, date range and site phase (default: last 30 days).
export default async function History({ searchParams }: {
  searchParams: Promise<{ site?: string; phase?: string; from?: string; to?: string }>;
}) {
  const t = await getT();
  const fmt = await getFmt();
  const q = await searchParams;
  const { db } = await session();
  const sites = await staffSites();
  const chosen = sites.find((s) => s.id === q.site)?.id;
  const ids = chosen ? [chosen] : sites.map((s) => s.id);
  const to = isDate(q.to) ? q.to! : bkkDate();
  const from = isDate(q.from) ? q.from! : shiftDate(to, -30);
  const phases = ids.length
    ? (await db.from("phases").select("id,name,site_id").in("site_id", ids).order("position")).data ?? []
    : [];
  const phase = phases.find((p) => p.id === q.phase)?.id;
  let query = db.from("daily_reports")
    .select(phase
      ? "id,site_id,work_date,status,submitted_at,report_entries!inner(status,phase_id,attachments(id))"
      : "id,site_id,work_date,status,submitted_at,report_entries(status,phase_id,attachments(id))")
    .in("site_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])
    .gte("work_date", from).lte("work_date", to)
    .order("work_date", { ascending: false }).order("site_id").limit(200);
  if (phase) query = query.eq("report_entries.phase_id", phase);
  const reports = ((await query).data ?? []) as unknown as {
    id: string; site_id: string; work_date: string; status: string; submitted_at: string | null;
    report_entries: { status: string; phase_id: string; attachments: { id: string }[] }[];
  }[];
  const nameOf = new Map(sites.map((s) => [s.id, s.name]));
  const multi = new Set(phases.map((p) => p.site_id)).size > 1;

  return (
    <Shell active="/history" title={t("history.title")}>
      <form className="card filters" action="/history">
        {sites.length > 1 && (
          <label className="field">
            <span className="hint">{t("history.site")}</span>
            <select className="select" name="site" defaultValue={chosen ?? ""}>
              <option value="">{t("history.allSites")}</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span className="hint">{t("history.phase")}</span>
          <select className="select" name="phase" defaultValue={phase ?? ""}>
            <option value="">{t("history.allPhases")}</option>
            {phases.map((p) => (
              <option key={p.id} value={p.id}>{multi ? `${nameOf.get(p.site_id)} · ${p.name}` : p.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="hint">{t("history.from")}</span>
          <input className="input" type="date" name="from" defaultValue={from} max={bkkDate()} />
        </label>
        <label className="field">
          <span className="hint">{t("history.to")}</span>
          <input className="input" type="date" name="to" defaultValue={to} max={bkkDate()} />
        </label>
        <button className="btn btn-secondary"><Icon name="history" />{t("history.search")}</button>
      </form>
      {!reports.length && <Empty icon="history" title={t("history.empty")} />}
      <div className="section">
        {reports.map((r) => {
          const sentEntries = r.report_entries.filter((e) => e.status !== "draft");
          const sent = sentEntries.length;
          const photo = sentEntries.flatMap((e) => e.attachments)[0]?.id;
          const state: ReportState = r.status === "submitted" || r.status === "no_work" ? (r.status as ReportState) : "open";
          return (
            <Link key={r.id} className="link-row" href={`/sites/${r.site_id}/${r.work_date}`}>
              <SiteCover size="avatar" name={nameOf.get(r.site_id) ?? ""} seed={r.site_id}
                photoId={photo} icon={r.status === "no_work" ? "pause" : "home"} />
              <span className="section" style={{ gap: 4, flex: 1 }}>
                <strong>{fmt.date(r.work_date, "medium")}</strong>
                <span className="muted">
                  {[nameOf.get(r.site_id), sent ? t("report.entryCount", { n: sent }) : null,
                    r.submitted_at ? fmt.time(r.submitted_at) : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="row">
                <Status state={state} />
                <Icon className="chev" name="chevron" />
              </span>
            </Link>
          );
        })}
      </div>
    </Shell>
  );
}
