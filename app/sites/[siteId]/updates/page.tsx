import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { namesOf, session, staffSite } from "@/lib/data";
import { bkkDate } from "@/lib/dates";
import { getFmt, getLang, getT } from "@/lib/lang";
import { Icon, phaseIcon } from "@/lib/icons";
import { phaseLabel } from "@/lib/phases";
import { Shell } from "../../../_components/Shell";
import { TaskPhotos } from "../../../_components/TaskPhotos";

// Contractor updates waiting for the site team. Accepting one turns it into a
// normal entry in today's report (photos copied, then submitted), so the
// office reviews it like any other entry. Returning it sends a note back.
export default async function Updates({ params, searchParams }: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ e?: string }>;
}) {
  const t = await getT();
  const fmt = await getFmt();
  const lang = await getLang();
  const [{ siteId }, { e }] = await Promise.all([params, searchParams]);
  const site = await staffSite(siteId);
  if (!site) notFound();
  const { db } = await session();
  const [updates, phases] = await Promise.all([
    db.from("task_updates").select("id,body,author_id,sent_at,assignment_id,assignments(title),task_files(id)")
      .eq("site_id", siteId).eq("status", "pending").order("sent_at"),
    db.from("phases").select("id,name,icon,name_i18n").eq("site_id", siteId).is("closed_at", null).order("position"),
  ]);
  const list = updates.data ?? [];
  const names = await namesOf(list.map((u) => u.author_id));
  const path = `/sites/${siteId}/updates`;

  async function accept(form: FormData) {
    "use server";
    const { db } = await session();
    const updateId = String(form.get("update"));
    const phase = String(form.get("phase") ?? "");
    const description = String(form.get("description") ?? "").trim().slice(0, 4000);
    const { data: u } = await db.from("task_updates").select("id,site_id,status,task_files(id,storage_path,mime_type,byte_size)")
      .eq("id", updateId).maybeSingle();
    if (!u || u.site_id !== siteId || u.status !== "pending" || !phase || !description) redirect(path + "?e=accept");
    const report = await db.rpc("ensure_report", { p_site: siteId, p_date: bkkDate() });
    if (report.error) redirect(path + "?e=accept");
    const entryId = randomUUID();
    const entry = await db.from("report_entries").insert({ id: entryId, report_id: report.data.id, site_id: siteId, phase_id: phase, description });
    if (entry.error) redirect(path + "?e=accept");
    for (const f of u.task_files ?? []) {
      const id = randomUUID();
      const row = await db.from("attachments").insert({ id, entry_id: entryId, site_id: siteId, mime_type: f.mime_type, byte_size: f.byte_size });
      if (row.error) redirect(path + "?e=accept");
      const copy = await db.storage.from("task-files").copy(f.storage_path, `${siteId}/${entryId}/${id}`, { destinationBucket: "report-files" });
      if (copy.error) redirect(path + "?e=accept");
    }
    const sent = await db.rpc("submit_entry", { p_entry: entryId });
    if (sent.error) redirect(path + "?e=accept");
    await db.rpc("review_task_update", { p_update: updateId, p_action: "accepted", p_entry: entryId });
    revalidatePath(path);
    redirect(path);
  }
  async function giveBack(form: FormData) {
    "use server";
    const { db } = await session();
    const { error } = await db.rpc("review_task_update", {
      p_update: String(form.get("update")), p_action: "returned", p_note: String(form.get("note") ?? ""),
    });
    revalidatePath(path);
    redirect(error ? path + "?e=return" : path);
  }

  return (
    <Shell back={{ href: `/sites/${siteId}/${bkkDate()}`, label: site.name }} title={t("updates.title")}>
      <p className="hint">{t("updates.hint")}</p>
      {e && <p className="notice error" role="alert"><Icon name="alert" />{t(e === "return" ? "updates.errReturn" : "updates.errAccept")}</p>}
      {list.length === 0 && <p className="hint">{t("updates.none")}</p>}
      {list.map((u) => (
        <article key={u.id} className="entry section">
          <div className="row spread">
            <strong>{(u.assignments as unknown as { title: string } | null)?.title}</strong>
            <span className="muted">{names.get(u.author_id) ?? t("role.contractor")} · {u.sent_at ? fmt.time(u.sent_at) : ""}</span>
          </div>
          <TaskPhotos files={u.task_files ?? []} />
          <form action={accept} className="section">
            <input type="hidden" name="update" value={u.id} />
            <label className="field">
              <span className="label">{t("updates.text")}</span>
              <textarea className="textarea" name="description" defaultValue={u.body} rows={3} maxLength={4000} required />
              <span className="hint">{t("updates.textHint")}</span>
            </label>
            <fieldset className="field">
              <legend className="label">{t("entry.phase")}</legend>
              <div className="phase-tiles">
                {(phases.data ?? []).map((p, i) => (
                  <label key={p.id} className="tile">
                    <input type="radio" name="phase" value={p.id} defaultChecked={i === 0} required />
                    <span><Icon name={phaseIcon(p.icon)} size={28} />{phaseLabel(p, lang)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="btn"><Icon name="check" />{t("updates.accept")}</button>
          </form>
          <details className="orig">
            <summary>{t("updates.return")}</summary>
            <form action={giveBack} className="comment-form">
              <input type="hidden" name="update" value={u.id} />
              <input className="input" name="note" required maxLength={1000} placeholder={t("updates.notePlaceholder")} aria-label={t("updates.notePlaceholder")} />
              <button className="btn btn-secondary">{t("updates.return")}</button>
            </form>
          </details>
        </article>
      ))}
    </Shell>
  );
}
