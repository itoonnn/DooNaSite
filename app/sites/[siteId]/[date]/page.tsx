import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { isManager, namesOf, session, staffSite } from "@/lib/data";
import { bkkDate, isWorkDate, shiftDate, thaiDate, thaiTime } from "@/lib/dates";
import { errorKey, hasKey, t, type MessageKey } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { EntryCard, ReviewBadge } from "../../../_components/EntryCard";
import { Empty, Shell, Status, type ReportState } from "../../../_components/Shell";
import { SiteCover } from "../../../_components/SiteCover";

type Comment = { id: string; kind: string; body: string; author_id: string; created_at: string };
type Entry = {
  id: string; status: string; review_status: string; phase_id: string; phase_name: string | null; description: string;
  location: string | null; workers: number | null; materials: string | null; next_plan: string | null;
  author_id: string; submitted_at: string | null; attachments: { id: string }[]; entry_comments: Comment[];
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
        .select("id,status,review_status,phase_id,phase_name,description,location,workers,materials,next_plan,author_id,submitted_at,attachments(id),entry_comments(id,kind,body,author_id,created_at)")
        .eq("report_id", report.data.id).order("submitted_at", { ascending: true })).data ?? [])
    : [];
  const phaseName = new Map((phases.data ?? []).map((p) => [p.id, p.name]));
  const iconOf = new Map((phases.data ?? []).map((p) => [p.id, p.icon]));
  const shown = entries.filter((e) => e.status !== "draft");
  const drafts = entries.filter((e) => e.status === "draft" && e.author_id === user.id);
  const names = await namesOf(entries.flatMap((e) => [e.author_id, ...e.entry_comments.map((c) => c.author_id)]));
  const status = report.data?.status;
  const state: ReportState = status === "submitted" || status === "no_work" ? status
    : drafts.length ? "draft" : report.data ? "open" : "none";
  const editable = isWorkDate(date) && status !== "no_work";
  const manager = isManager(site.role);
  const path = `/sites/${siteId}/${date}`;

  async function noWork(form: FormData) {
    "use server";
    const { db } = await session();
    const r = await db.rpc("ensure_report", { p_site: siteId, p_date: date });
    const res = r.error ? r : await db.rpc("mark_no_work", { p_report: r.data.id, p_reason: String(form.get("reason") ?? "") });
    revalidatePath(path);
    redirect(res.error ? `${path}?error=${errorKey(res.error.message, "report")}` : path);
  }
  async function reviewEntry(form: FormData) {
    "use server";
    const { db } = await session();
    const entry = String(form.get("entry"));
    const res = await db.rpc("review_entry", {
      p_entry: entry, p_action: String(form.get("action")), p_message: String(form.get("message") ?? ""),
    });
    revalidatePath(path);
    redirect(res.error ? `${path}?error=${errorKey(res.error.message, "review")}#entry-${entry}` : `${path}#entry-${entry}`);
  }
  async function comment(form: FormData) {
    "use server";
    const { db } = await session();
    const entry = String(form.get("entry"));
    const body = String(form.get("body") ?? "").trim();
    if (body) await db.from("entry_comments").insert({ entry_id: entry, site_id: siteId, body });
    revalidatePath(path);
    redirect(`${path}#entry-${entry}`);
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
          {report.data && (
            <Link className="btn btn-ghost" href={path + "/history"}><Icon name="history" />{t("report.history")}</Link>
          )}
        </div>
      </div>

      {error && (
        <p className="notice error" role="alert">
          <Icon name="alert" />
          {hasKey(error) ? t(error) : t("report.error.generic")}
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
          {!shown.length && <Empty title={t("report.empty")} hint={editable ? t("report.emptyHint") : undefined} />}
          {shown.map((e) => {
            const thread = [...e.entry_comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
            return (
              <EntryCard key={e.id} entry={e} phaseName={e.phase_name ?? phaseName.get(e.phase_id) ?? ""}
                icon={iconOf.get(e.phase_id)} author={names.get(e.author_id)} badge={<ReviewBadge state={e.review_status} />}>
                {thread.length > 0 && (
                  <ol className="thread">
                    {thread.map((c) => (
                      <li key={c.id} className={"msg " + c.kind}>
                        <span className="msg-meta">
                          {c.kind !== "comment" && <strong>{t(("comment.kind." + c.kind) as MessageKey)}</strong>}
                          <span>{names.get(c.author_id) ?? ""}</span>
                          <span>{thaiTime(c.created_at)}</span>
                        </span>
                        {c.body && <span className="msg-body">{c.body}</span>}
                      </li>
                    ))}
                  </ol>
                )}
                {e.status === "returned" && e.author_id === user.id && (
                  <Link className="btn btn-block" href={`${path}/new?entry=${e.id}`}>
                    <Icon name="pencil" />{t("entry.fixReturned")}
                  </Link>
                )}
                {manager && e.status === "submitted" && (
                  <form action={reviewEntry} className="review-form">
                    <input type="hidden" name="entry" value={e.id} />
                    <textarea className="textarea" name="message" rows={2} maxLength={2000}
                      placeholder={t("review.messagePlaceholder")} aria-label={t("review.messagePlaceholder")} />
                    <div className="review-actions">
                      <button className="btn" name="action" value="approved"><Icon name="check" />{t("review.approve")}</button>
                      <button className="btn btn-secondary" name="action" value="needs_info"><Icon name="chat" />{t("review.askInfo")}</button>
                      <button className="btn btn-danger" name="action" value="returned"><Icon name="back" />{t("review.return")}</button>
                    </div>
                  </form>
                )}
                {!(manager && e.status === "submitted") && (
                  <form action={comment} className="comment-form">
                    <input type="hidden" name="entry" value={e.id} />
                    <input className="input" name="body" maxLength={2000} required
                      placeholder={t("comment.placeholder")} aria-label={t("comment.placeholder")} />
                    <button className="btn btn-secondary"><Icon name="send" />{t("comment.send")}</button>
                  </form>
                )}
              </EntryCard>
            );
          })}
        </section>
      )}

      {editable && !shown.length && (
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
