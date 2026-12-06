import Link from "next/link";
import { session, staffSites } from "@/lib/data";
import { bkkDate, thaiDate } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { Empty, Shell, Status, type ReportState } from "../_components/Shell";
import { PhotoStrip, SiteCover } from "../_components/SiteCover";

export default async function Today() {
  const { db, user } = await session();
  const { error } = await db.rpc("accept_invites");
  if (error) throw Error("ไม่สามารถตรวจคำเชิญได้");
  const today = bkkDate();
  const [sites, tasks] = await Promise.all([
    staffSites(),
    db.from("assignments").select("id,site_id,title").eq("contractor_id", user.id).order("title"),
  ]);
  if (tasks.error) throw Error("ไม่สามารถโหลดงานได้");
  const ids = sites.map((s) => s.id);
  const [reports, entries, photos] = ids.length
    ? await Promise.all([
        db.from("daily_reports").select("id,site_id,status").eq("work_date", today).in("site_id", ids),
        db.from("report_entries").select("site_id,status,author_id,daily_reports!inner(work_date)")
          .eq("daily_reports.work_date", today).in("site_id", ids),
        // Newest submitted photos across the user's sites: card cover fallback and today's strip.
        db.from("attachments").select("id,site_id,added_at,report_entries!inner(status)")
          .eq("report_entries.status", "submitted").in("site_id", ids)
          .order("added_at", { ascending: false }).limit(200),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const reportOf = new Map((reports.data ?? []).map((r) => [r.site_id, r]));
  const photosOf = new Map<string, { id: string; added_at: string }[]>();
  for (const p of photos.data ?? []) photosOf.set(p.site_id, [...(photosOf.get(p.site_id) ?? []), p]);

  function stateOf(siteId: string): { state: ReportState; sent: number } {
    const mine = (entries.data ?? []).filter((e) => e.site_id === siteId);
    const sent = mine.filter((e) => e.status === "submitted").length;
    const report = reportOf.get(siteId);
    if (report?.status === "submitted" || report?.status === "no_work") return { state: report.status, sent };
    if (mine.some((e) => e.status === "draft" && e.author_id === user.id)) return { state: "draft", sent };
    return { state: report ? "open" : "none", sent };
  }

  return (
    <Shell active="/workspace">
      <div className="page-head">
        <p className="eyebrow">{thaiDate(today)}</p>
        <h1 className="page-title">{t("today.title")}</h1>
      </div>

      {!sites.length && !tasks.data.length && (
        <Empty icon="clock" title={t("today.noSites")} hint={t("today.noSitesHint")} />
      )}

      {sites.length > 0 && (
        <ul className="site-list">
          {sites.map((site) => {
            const { state, sent } = stateOf(site.id);
            const href = `/sites/${site.id}/${today}`;
            const all = photosOf.get(site.id) ?? [];
            const todays = all.filter((p) => bkkDate(new Date(p.added_at)) === today).map((p) => p.id);
            return (
              <li key={site.id} className="site">
                <SiteCover name={site.name} seed={site.id} coverUrl={site.cover} photoId={all[0]?.id}>
                  <Status state={state} />
                </SiteCover>
                <div className="site-body">
                  <div>
                    <h2 className="site-name">{site.name}</h2>
                    <p className="site-meta">
                      {[site.project, t(("role." + site.role) as "role.chief"), sent ? t("report.entryCount", { n: sent }) : null]
                        .filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <PhotoStrip ids={todays} label={t("today.photosToday")} />
                  {state !== "no_work" && (
                    <Link className="btn btn-lg btn-block" href={href + "/new"}>
                      <Icon name="camera" size={22} />
                      {t("today.capture")}
                    </Link>
                  )}
                  <Link className="btn btn-ghost btn-block" href={href}>{t("today.open")}</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {tasks.data.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("today.assignments")}</h2>
          {tasks.data.map((task) => (
            <Link key={task.id} className="link-row" href={"/work/" + task.id}>
              <span>{task.title}</span>
              <Icon className="chev" name="chevron" />
            </Link>
          ))}
        </section>
      )}
    </Shell>
  );
}
