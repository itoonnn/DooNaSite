import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isManager, namesOf, session, staffSites } from "@/lib/data";
import { errorKey, hasKey, type MessageKey } from "@/lib/i18n";
import { getFmt, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { ReviewBadge } from "../_components/EntryCard";
import { Empty, Shell } from "../_components/Shell";

type Item = {
  id: string; site_id: string; phase_name: string | null; description: string; submitted_at: string | null;
  author_id: string; review_status: string; status: string; daily_reports: { work_date: string }; attachments: { id: string }[];
};
const select = "id,site_id,phase_name,description,submitted_at,author_id,review_status,status,daily_reports!inner(work_date),attachments(id)";

// What needs attention: entries to review (managers), entries to fix or answer
// (authors), and open follow-ups with an owner, a date and a status.
export default async function Inbox({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = await getT();
  const fmt = await getFmt();
  const { error } = await searchParams;
  const { db, user } = await session();
  const sites = await staffSites();
  const managed = sites.filter((s) => isManager(s.role)).map((s) => s.id);
  const all = sites.map((s) => s.id);
  const [toReview, toFix, followups] = await Promise.all([
    managed.length
      ? db.from("report_entries").select(select).eq("status", "submitted").in("review_status", ["pending", "needs_info"])
          .in("site_id", managed).order("submitted_at", { ascending: false }).limit(50)
      : { data: [] },
    db.from("report_entries").select(select).eq("author_id", user.id)
      .or("status.eq.returned,review_status.eq.needs_info").order("submitted_at", { ascending: false }).limit(50),
    all.length
      ? db.from("followups").select("id,site_id,entry_id,title,status,assignee,due_date,created_by,created_at")
          .in("site_id", all).neq("status", "closed").order("created_at", { ascending: false })
      : { data: [] },
  ]);
  const review = (toReview.data ?? []) as unknown as Item[];
  const fix = ((toFix.data ?? []) as unknown as Item[]).filter((e) => e.status !== "draft");
  const open = followups.data ?? [];
  const names = await namesOf([...review.map((e) => e.author_id), ...open.flatMap((f) => [f.assignee, f.created_by])]);
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const staffOf = new Map<string, { user_id: string; display_name: string }[]>();
  await Promise.all([...new Set(open.map((f) => f.site_id))].filter((s) => managed.includes(s)).map(async (s) => {
    staffOf.set(s, (await db.rpc("site_staff", { p_site: s })).data ?? []);
  }));

  async function updateFollowup(form: FormData) {
    "use server";
    const { db } = await session();
    const patch: Record<string, string | null> = { status: String(form.get("status")) };
    if (form.has("assignee")) patch.assignee = String(form.get("assignee")) || null;
    if (form.has("due_date")) patch.due_date = String(form.get("due_date")) || null;
    const res = await db.from("followups").update(patch).eq("id", String(form.get("id")));
    revalidatePath("/inbox");
    redirect(res.error ? `/inbox?error=${errorKey(res.error.message, "followup")}` : "/inbox");
  }

  const row = (e: Item) => (
    <Link key={e.id} className="link-row" href={`/sites/${e.site_id}/${e.daily_reports.work_date}#entry-${e.id}`}>
      {e.attachments[0] ? (
        // eslint-disable-next-line @next/next/no-img-element -- private media
        <img className="row-thumb" src={"/api/media/" + e.attachments[0].id + "?w=320"} alt="" loading="lazy" />
      ) : <span className="row-thumb" />}
      <span className="section" style={{ gap: 2, flex: 1, minWidth: 0 }}>
        <strong>{siteName.get(e.site_id)} · {e.phase_name}</strong>
        <span className="muted clip">{e.description}</span>
        <span className="muted">
          {[names.get(e.author_id), fmt.date(e.daily_reports.work_date, "medium"), e.submitted_at ? fmt.time(e.submitted_at) : null]
            .filter(Boolean).join(" · ")}
        </span>
      </span>
      <ReviewBadge state={e.review_status} />
    </Link>
  );

  return (
    <Shell active="/inbox" title={t("inbox.title")}>
      {error && (
        <p className="notice error" role="alert"><Icon name="alert" />{hasKey(error) ? t(error) : t("report.error.generic")}</p>
      )}
      {managed.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t("inbox.toReview")} <span className="count">{review.length}</span></h2>
          {review.length ? review.map(row) : <Empty icon="check" title={t("inbox.reviewEmpty")} />}
        </section>
      )}
      {(fix.length > 0 || !managed.length) && (
        <section className="section">
          <h2 className="section-title">{t("inbox.toFix")} <span className="count">{fix.length}</span></h2>
          {fix.length ? fix.map(row) : <Empty icon="check" title={t("inbox.fixEmpty")} />}
        </section>
      )}
      <section className="section">
        <h2 className="section-title">{t("followup.title")} <span className="count">{open.length}</span></h2>
        {!open.length && <Empty icon="flag" title={t("followup.empty")} />}
        {open.map((f) => {
          const canManage = managed.includes(f.site_id);
          const canEdit = canManage || f.assignee === user.id || f.created_by === user.id;
          return (
            <article key={f.id} className="entry followup">
              <div className="row spread">
                <span className="row"><span className="phase-badge sm flag"><Icon name="flag" size={18} /></span>
                  <strong>{siteName.get(f.site_id)}</strong></span>
                <span className={"status " + (f.status === "open" ? "attention" : "info")}>
                  <Icon name={f.status === "open" ? "flag" : "clock"} size={16} />
                  {t(("followup.status." + f.status) as MessageKey)}
                </span>
              </div>
              <p className="entry-body">{f.title}</p>
              <p className="facts">
                <span><Icon name="user" size={16} />{f.assignee ? names.get(f.assignee) : t("followup.unassigned")}</span>
                {f.due_date && <span><Icon name="clock" size={16} />{fmt.date(f.due_date, "medium")}</span>}
                <span>{names.get(f.created_by)} · {fmt.date(f.created_at.slice(0, 10), "medium")}</span>
              </p>
              {canEdit && (
                <form action={updateFollowup} className="followup-form">
                  <input type="hidden" name="id" value={f.id} />
                  <label className="field">
                    <span className="hint">{t("followup.title")}</span>
                    <select className="select" name="status" defaultValue={f.status}>
                      {["open", "in_progress", "closed"].map((s) => (
                        <option key={s} value={s}>{t(("followup.status." + s) as MessageKey)}</option>
                      ))}
                    </select>
                  </label>
                  {canManage && (
                    <>
                      <label className="field">
                        <span className="hint">{t("followup.assignee")}</span>
                        <select className="select" name="assignee" defaultValue={f.assignee ?? ""}>
                          <option value="">{t("followup.unassigned")}</option>
                          {(staffOf.get(f.site_id) ?? []).map((p) => (
                            <option key={p.user_id} value={p.user_id}>{p.display_name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span className="hint">{t("followup.due")}</span>
                        <input className="input" type="date" name="due_date" defaultValue={f.due_date ?? ""} />
                      </label>
                    </>
                  )}
                  <button className="btn btn-secondary">{t("followup.save")}</button>
                </form>
              )}
            </article>
          );
        })}
      </section>
    </Shell>
  );
}
