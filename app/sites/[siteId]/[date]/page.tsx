import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { session, staffSite } from "@/lib/data";
import { bkkDate, isWorkDate, shiftDate, thaiDate, thaiTime } from "@/lib/dates";
import { errorKey, t } from "@/lib/i18n";
import { Icon, phaseIcon } from "@/lib/icons";
import { Empty, Shell, Status, type ReportState } from "../../../_components/Shell";
import { SiteCover } from "../../../_components/SiteCover";

type Entry = {
  id: string; status: string; phase_id: string; phase_name: string | null; description: string;
  location: string | null; workers: number | null; materials: string | null; next_plan: string | null;
  author_id: string; submitted_at: string | null; attachments: { id: string }[];
};

export default async function ReportPage({ params, searchParams }: {
  params: Promise<{ siteId: string; date: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ siteId, date }, { error }] = await Promise.all([params, searchParams]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > bkkDate()) notFound();
  const site = await staffSite(siteId);
  if (!site) notFound();
  const { db, user } = await session();
  const [report, phases] = await Promise.all([
    db.from("daily_reports").select("id,status,no_work_reason,submitted_at")
      .eq("site_id", siteId).eq("work_date", date).maybeSingle(),
    db.from("phases").select("id,name,icon").eq("site_id", siteId),
  ]);
  const entries: Entry[] = report.data
    ? ((await db.from("report_entries")
        .select("id,status,phase_id,phase_name,description,location,workers,materials,next_plan,author_id,submitted_at,attachments(id)")
        .eq("report_id", report.data.id).order("submitted_at", { ascending: true })).data ?? [])
    : [];
  const phaseName = new Map((phases.data ?? []).map((p) => [p.id, p.name]));
  const iconOf = new Map((phases.data ?? []).map((p) => [p.id, p.icon]));
  const sent = entries.filter((e) => e.status === "submitted");
  const drafts = entries.filter((e) => e.status === "draft" && e.author_id === user.id);
  const status = report.data?.status;
  const state: ReportState = status === "submitted" || status === "no_work" ? status
    : drafts.length ? "draft" : report.data ? "open" : "none";
  const editable = isWorkDate(date) && status !== "no_work";
  const path = `/sites/${siteId}/${date}`;

  async function noWork(form: FormData) {
    "use server";
    const { db } = await session();
    const r = await db.rpc("ensure_report", { p_site: siteId, p_date: date });
    const res = r.error ? r : await db.rpc("mark_no_work", { p_report: r.data.id, p_reason: String(form.get("reason") ?? "") });
    redirect(res.error ? `${path}?error=${errorKey(res.error.message, "report").split(".").pop()}` : path);
  }

  const prev = shiftDate(date, -1), next = shiftDate(date, 1);
  return (
    <Shell
      back={{ href: "/workspace", label: t("nav.today") }}
      action={editable ? (
        <Link className="btn btn-lg btn-block" href={path + "/new"}>
          <Icon name="camera" size={22} />
          {t("today.capture")}
        </Link>
      ) : undefined}
    >
      <div className="page-head">
        <div className="row spread">
          <div className="row">
            <SiteCover size="avatar" name={site.name} seed={siteId} coverUrl={site.cover} />
            <p className="eyebrow">{[site.project, site.name].filter(Boolean).join(" · ")}</p>
          </div>
          <nav className="date-nav" aria-label="เลือกวัน">
            <Link className="icon-btn" href={`/sites/${siteId}/${prev}`} aria-label={thaiDate(prev, "medium")}>
              <Icon name="back" />
            </Link>
            <Link className="icon-btn" href={`/sites/${siteId}/${next}`} aria-label={thaiDate(next, "medium")}
              aria-disabled={next > bkkDate()}>
              <Icon name="chevron" />
            </Link>
          </nav>
        </div>
        <h1 className="page-title">{thaiDate(date)}</h1>
        <div className="row">
          <Status state={state} />
          {report.data?.submitted_at && (
            <span className="muted">{t("report.submittedAt", { time: thaiTime(report.data.submitted_at) })}</span>
          )}
        </div>
      </div>

      {error && (
        <p className="notice error" role="alert">
          <Icon name="alert" />
          {t(("report.error." + error) as "report.error.generic")}
        </p>
      )}

      {status === "no_work" && (
        <p className="notice info">
          <Icon name="pause" />
          {report.data?.no_work_reason}
        </p>
      )}

      {drafts.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("report.myDrafts")}</h2>
          {drafts.map((e) => (
            <Link key={e.id} className="link-row" href={`${path}/new?entry=${e.id}`}>
              <span className="row">
                <Status state="entryDraft" />
                <span>{phaseName.get(e.phase_id)}</span>
                <span className="muted">{e.description.slice(0, 40) || t("report.photos", { n: e.attachments.length })}</span>
              </span>
              <span className="row muted">{t("report.continue")}<Icon className="chev" name="chevron" /></span>
            </Link>
          ))}
        </section>
      )}

      {status !== "no_work" && (
        <section className="section">
          <h2 className="section-title">{t("report.entries")}</h2>
          {!sent.length && <Empty title={t("report.empty")} hint={editable ? t("report.emptyHint") : undefined} />}
          {sent.map((e) => (
            <article key={e.id} className="entry">
              <div className="row spread">
                <span className="row">
                  <span className="phase-badge sm"><Icon name={phaseIcon(iconOf.get(e.phase_id))} size={20} /></span>
                  <strong>{e.phase_name ?? phaseName.get(e.phase_id)}</strong>
                </span>
                {e.submitted_at && <span className="muted">{thaiTime(e.submitted_at)}</span>}
              </div>
              {e.attachments.length > 0 && (
                <div className="entry-photos">
                  {e.attachments.map((a, i) => (
                    <a key={a.id} href={"/api/media/" + a.id} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, per-request media */}
                      <img src={"/api/media/" + a.id} alt={`รูปที่ ${i + 1} ${e.phase_name ?? ""}`} loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
              <p className="entry-body">{e.description}</p>
              {(e.location || e.workers != null || e.materials || e.next_plan) && (
                <p className="facts">
                  {e.location && <span><Icon name="pin" size={16} />{e.location}</span>}
                  {e.workers != null && <span><Icon name="people" size={16} />{t("report.workers", { n: e.workers })}</span>}
                  {e.materials && <span>{t("entry.materials")}: {e.materials}</span>}
                  {e.next_plan && <span>{t("entry.nextPlan")}: {e.next_plan}</span>}
                </p>
              )}
            </article>
          ))}
        </section>
      )}

      {editable && !sent.length && (
        <details className="more card">
          <summary><Icon name="chevron" />{t("report.noWork")}</summary>
          <form action={noWork}>
            <label className="field">
              <span className="label">{t("report.noWorkReason")}</span>
              <textarea className="textarea" name="reason" required maxLength={500}
                placeholder={t("report.noWorkPlaceholder")} rows={3} />
            </label>
            <button className="btn btn-secondary">{t("report.noWorkSave")}</button>
          </form>
        </details>
      )}
    </Shell>
  );
}
