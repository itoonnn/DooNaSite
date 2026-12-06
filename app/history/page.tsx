import Link from "next/link";
import { session, staffSites } from "@/lib/data";
import { bkkDate, shiftDate, thaiDate, thaiTime } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { Empty, Shell, Status, type ReportState } from "../_components/Shell";
import { SiteCover } from "../_components/SiteCover";

// Reports for the last 30 days, newest first, filterable by site.
export default async function History({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const { site } = await searchParams;
  const { db } = await session();
  const sites = await staffSites();
  const chosen = sites.find((s) => s.id === site)?.id;
  const ids = chosen ? [chosen] : sites.map((s) => s.id);
  const reports = ids.length
    ? (await db.from("daily_reports")
        .select("id,site_id,work_date,status,submitted_at,report_entries(status,attachments(id))")
        .in("site_id", ids).gte("work_date", shiftDate(bkkDate(), -30))
        .order("work_date", { ascending: false }).order("site_id")).data ?? []
    : [];
  const nameOf = new Map(sites.map((s) => [s.id, s.name]));

  return (
    <Shell active="/history" title={t("history.title")}>
      {sites.length > 1 && (
        <form className="row" action="/history">
          <label className="field" style={{ flex: 1 }}>
            <span className="visually-hidden">{t("history.site")}</span>
            <select className="select" name="site" defaultValue={chosen ?? ""}>
              <option value="">{t("history.allSites")}</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button className="btn btn-secondary">{t("history.site")}</button>
        </form>
      )}
      {!reports.length && <Empty icon="history" title={t("history.empty")} />}
      <div className="section">
        {reports.map((r) => {
          const sentEntries = r.report_entries.filter((e) => e.status === "submitted");
          const sent = sentEntries.length;
          const photo = sentEntries.flatMap((e) => e.attachments)[0]?.id;
          const state: ReportState = r.status === "submitted" || r.status === "no_work" ? r.status : "open";
          return (
            <Link key={r.id} className="link-row" href={`/sites/${r.site_id}/${r.work_date}`}>
              <SiteCover size="avatar" name={nameOf.get(r.site_id) ?? ""} seed={r.site_id}
                photoId={photo} icon={r.status === "no_work" ? "pause" : "home"} />
              <span className="section" style={{ gap: 4, flex: 1 }}>
                <strong>{thaiDate(r.work_date, "medium")}</strong>
                <span className="muted">
                  {[nameOf.get(r.site_id), sent ? t("report.entryCount", { n: sent }) : null,
                    r.submitted_at ? thaiTime(r.submitted_at) : null].filter(Boolean).join(" · ")}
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
