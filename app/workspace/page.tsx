import Link from "next/link";
import { isManager, session, staffSites } from "@/lib/data";
import { bkkDate, shiftDate } from "@/lib/dates";
import { getFmt, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Empty, Shell, Status, type ReportState } from "../_components/Shell";
import { PhotoStrip, SiteCover } from "../_components/SiteCover";

export default async function Today({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const t = await getT();
  const fmt = await getFmt();
  const { date: asked } = await searchParams;
  const { db, user } = await session();
  const { error } = await db.rpc("accept_invites");
  if (error) throw Error("ไม่สามารถตรวจคำเชิญได้");
  const today = bkkDate();
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const [sites, tasks] = await Promise.all([
    staffSites(),
    db.from("assignments").select("id,site_id,title").eq("contractor_id", user.id).order("title"),
  ]);
  if (tasks.error) throw Error("ไม่สามารถโหลดงานได้");
  const ids = sites.map((s) => s.id);
  const managed = sites.filter((s) => isManager(s.role)).map((s) => s.id);
  const empty = { data: [] as never[] };
  const [reports, entries, photos, queue, followups] = ids.length
    ? await Promise.all([
        db.from("daily_reports").select("id,site_id,status").eq("work_date", day).in("site_id", ids),
        db.from("report_entries").select("site_id,status,author_id,daily_reports!inner(work_date)")
          .eq("daily_reports.work_date", day).in("site_id", ids),
        // Newest submitted photos across the user's sites: card cover fallback and the day's strip.
        db.from("attachments").select("id,site_id,added_at,report_entries!inner(status)")
          .eq("report_entries.status", "submitted").in("site_id", ids)
          .order("added_at", { ascending: false }).limit(200),
        managed.length
          ? db.from("report_entries").select("site_id").eq("status", "submitted")
              .in("review_status", ["pending", "needs_info"]).in("site_id", managed)
          : empty,
        db.from("followups").select("site_id").neq("status", "closed").in("site_id", ids),
      ])
    : [empty, empty, empty, empty, empty];
  const reportOf = new Map((reports.data ?? []).map((r) => [r.site_id, r]));
  const photosOf = new Map<string, { id: string; added_at: string }[]>();
  for (const p of photos.data ?? []) photosOf.set(p.site_id, [...(photosOf.get(p.site_id) ?? []), p]);
  const countBy = (rows: { site_id: string }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.site_id, (m.get(r.site_id) ?? 0) + 1);
    return m;
  };
  const toReview = countBy(queue.data ?? []), open = countBy(followups.data ?? []);

  function stateOf(siteId: string): { state: ReportState; sent: number } {
    const mine = (entries.data ?? []).filter((e) => e.site_id === siteId);
    const sent = mine.filter((e) => e.status !== "draft").length;
    const report = reportOf.get(siteId);
    if (report?.status === "submitted" || report?.status === "no_work") return { state: report.status, sent };
    if (mine.some((e) => e.status === "draft" && e.author_id === user.id)) return { state: "draft", sent };
    return { state: report ? "open" : "none", sent };
  }
  const states = new Map(sites.map((s) => [s.id, stateOf(s.id)]));
  const done = [...states.values()].filter((s) => s.state === "submitted" || s.state === "no_work").length;
  const reviewTotal = [...toReview.values()].reduce((a, b) => a + b, 0);
  const openTotal = [...open.values()].reduce((a, b) => a + b, 0);
  const prev = shiftDate(day, -1), next = shiftDate(day, 1);

  return (
    <Shell active="/workspace">
      <div className="page-head">
        <div className="row spread">
          <p className="eyebrow">{fmt.date(day)}</p>
          {managed.length > 0 && (
            <nav className="date-nav" aria-label="เลือกวัน">
              <Link className="icon-btn" href={`/workspace?date=${prev}`} aria-label={fmt.date(prev, "medium")}><Icon name="back" /></Link>
              <Link className="icon-btn" href={`/workspace?date=${next}`} aria-label={fmt.date(next, "medium")}
                aria-disabled={next > today}><Icon name="chevron" /></Link>
            </nav>
          )}
        </div>
        <h1 className="page-title">{day === today ? t("today.title") : fmt.date(day, "medium")}</h1>
        {managed.length > 0 && (
          <div className="summary">
            <span className={"status " + (done === sites.length ? "success" : "neutral")}>
              <Icon name="check" size={16} />{t("dash.sent", { n: done, total: sites.length })}
            </span>
            <Link href="/inbox" className={"status " + (reviewTotal ? "attention" : "neutral")}>
              <Icon name="clock" size={16} />{t("dash.toReview", { n: reviewTotal })}
            </Link>
            <Link href="/inbox" className={"status " + (openTotal ? "attention" : "neutral")}>
              <Icon name="flag" size={16} />{t("dash.followups", { n: openTotal })}
            </Link>
          </div>
        )}
      </div>

      {!sites.length && !tasks.data.length && (
        <Empty icon="clock" title={t("today.noSites")} hint={t("today.noSitesHint")} />
      )}

      {sites.length > 0 && (
        <ul className="site-list">
          {sites.map((site) => {
            const { state, sent } = states.get(site.id)!;
            const href = `/sites/${site.id}/${day}`;
            const all = photosOf.get(site.id) ?? [];
            const dayPhotos = all.filter((p) => bkkDate(new Date(p.added_at)) === day).map((p) => p.id);
            const manager = isManager(site.role);
            const capture = state !== "no_work" && day === today && (
              <Link className={manager ? "btn btn-ghost btn-block" : "btn btn-lg btn-block"} href={href + "/new"}>
                <Icon name="camera" size={22} />{t("today.capture")}
              </Link>
            );
            return (
              <li key={site.id} className="site">
                <SiteCover name={site.name} seed={site.id} coverUrl={site.cover} photoId={all[0]?.id}>
                  <Status state={state} />
                </SiteCover>
                <div className="site-body">
                  <div className="row spread">
                    <div>
                      <h2 className="site-name">{site.name}</h2>
                      <p className="site-meta">
                        {[site.project, t(("role." + site.role) as "role.chief"), sent ? t("report.entryCount", { n: sent }) : null]
                          .filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {manager && (
                      <Link className="icon-btn" href={`/sites/${site.id}/settings`} aria-label={t("manage.title")}>
                        <Icon name="gear" />
                      </Link>
                    )}
                  </div>
                  {(toReview.get(site.id) || open.get(site.id)) ? (
                    <div className="summary">
                      {toReview.get(site.id) ? <span className="status attention"><Icon name="clock" size={16} />{t("dash.toReview", { n: toReview.get(site.id)! })}</span> : null}
                      {open.get(site.id) ? <span className="status attention"><Icon name="flag" size={16} />{t("dash.followups", { n: open.get(site.id)! })}</span> : null}
                    </div>
                  ) : null}
                  <PhotoStrip ids={dayPhotos} label={t("today.photosToday")} />
                  {!manager && capture}
                  <Link className={manager ? "btn btn-lg btn-block" : "btn btn-ghost btn-block"} href={href}>{t("today.open")}</Link>
                  {manager && capture}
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
