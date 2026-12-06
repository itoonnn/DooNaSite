import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isManager, namesOf, session, staffSite } from "@/lib/data";
import { getFmt, getLang, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { isLang, type Lang } from "@/lib/i18n";
import { Shell } from "../../../_components/Shell";
import InviteForm from "./InviteForm";

type Row = {
  kind: "member" | "chief" | "invite"; id: string; email: string; display_name: string | null;
  role: string; task_id: string | null; task: string | null; expires_at: string | null; lang: string | null;
};

// The site's people: chiefs manage members and invites; chiefs and site heads
// manage contractor tasks. The database re-checks every action (RPCs).
export default async function Team({ params }: { params: Promise<{ siteId: string }> }) {
  const t = await getT();
  const fmt = await getFmt();
  const lang = await getLang();
  const { siteId } = await params;
  const site = await staffSite(siteId);
  if (!site || !isManager(site.role)) notFound();
  const chief = site.role === "chief";
  const { db, user } = await session();
  const [team, tasks, siteRow] = await Promise.all([
    db.rpc("site_team", { p_site: siteId }),
    db.from("assignments").select("id,title,contractor_id,closed_at").eq("site_id", siteId).order("closed_at", { nullsFirst: true }).order("title"),
    db.from("sites").select("org_id").eq("id", siteId).single(),
  ]);
  const orgId = siteRow.data?.org_id as string;
  if (team.error || tasks.error) throw Error("team_load_failed");
  const rows = (team.data ?? []) as Row[];
  const members = rows.filter((r) => r.kind === "member");
  const chiefs = rows.filter((r) => r.kind === "chief");
  const invites = rows.filter((r) => r.kind === "invite");
  const contractorNames = await namesOf((tasks.data ?? []).map((a) => a.contractor_id));
  const path = `/sites/${siteId}/team`;

  async function setRole(form: FormData) {
    "use server";
    const { db } = await session();
    await db.rpc("set_member_role", { p_site: siteId, p_user: String(form.get("user")), p_role: String(form.get("role")) });
    revalidatePath(path);
    redirect(path);
  }
  async function remove(form: FormData) {
    "use server";
    const { db } = await session();
    await db.rpc("remove_member", { p_site: siteId, p_user: String(form.get("user")) });
    revalidatePath(path);
    redirect(path);
  }
  async function cancel(form: FormData) {
    "use server";
    const { db } = await session();
    await db.rpc("cancel_invite", { p_invite: String(form.get("invite")) });
    revalidatePath(path);
    redirect(path);
  }
  async function addTask(form: FormData) {
    "use server";
    const { db } = await session();
    const title = String(form.get("title") ?? "").trim().slice(0, 200);
    if (title) await db.from("assignments").insert({ id: crypto.randomUUID(), site_id: siteId, title });
    revalidatePath(path);
    redirect(path);
  }
  async function removeChief(form: FormData) {
    "use server";
    const { db } = await session();
    const { data } = await db.from("sites").select("org_id").eq("id", siteId).single();
    await db.rpc("remove_chief", { p_org: data?.org_id, p_user: String(form.get("user")) });
    revalidatePath(path);
    redirect(path);
  }
  async function closeTask(form: FormData) {
    "use server";
    const { db } = await session();
    await db.from("assignments").update({ closed_at: form.get("closed") === "1" ? null : new Date().toISOString() })
      .eq("id", String(form.get("task"))).eq("site_id", siteId);
    revalidatePath(path);
    redirect(path);
  }
  async function unassign(form: FormData) {
    "use server";
    const { db } = await session();
    await db.rpc("remove_contractor", { p_assignment: String(form.get("task")) });
    revalidatePath(path);
    redirect(path);
  }

  const who = (r: Row) => r.display_name || r.email;
  const inviteLang = (r: Row): Lang => (isLang(r.lang) ? r.lang : lang);
  const memberInvites = invites.filter((i) => !i.task_id);

  return (
    <Shell back={{ href: `/sites/${siteId}/settings`, label: t("manage.title") }} title={t("team.title")}>
      <p className="eyebrow">{site.name}</p>

      <section className="section">
        <h2 className="section-title"><Icon name="people" />{t("team.members")}</h2>
        {chiefs.map((c) => (
          <article key={c.id} className="entry team-row">
            <span className="team-name">{who(c)}{c.id === user.id && <span className="hint"> · {t("team.you")}</span>}</span>
            <div className="row">
              <span className="status info">{t("role.chief")}</span>
              {chief && c.id !== user.id && (
                <details className="confirm">
                  <summary className="btn btn-ghost">{t("team.remove")}</summary>
                  <form action={removeChief} className="confirm-body">
                    <input type="hidden" name="user" value={c.id} />
                    <p className="hint">{t("team.removeChiefHint")}</p>
                    <button className="btn btn-danger">{t("team.removeConfirm")} {who(c)}</button>
                  </form>
                </details>
              )}
            </div>
          </article>
        ))}
        {members.map((m) => (
          <article key={m.id} className="entry team-row">
            <span className="team-name">{who(m)}<span className="hint">{m.display_name ? m.email : ""}</span></span>
            {chief ? (
              <div className="row">
                <form action={setRole} className="row">
                  <input type="hidden" name="user" value={m.id} />
                  <label className="visually-hidden" htmlFor={"role-" + m.id}>{t("team.role")}</label>
                  <select id={"role-" + m.id} className="select" name="role" defaultValue={m.role}>
                    <option value="foreman">{t("role.foreman")}</option>
                    <option value="site_head">{t("role.site_head")}</option>
                  </select>
                  <button className="btn btn-secondary">{t("manage.save")}</button>
                </form>
                <details className="confirm">
                  <summary className="btn btn-ghost">{t("team.remove")}</summary>
                  <form action={remove} className="confirm-body">
                    <input type="hidden" name="user" value={m.id} />
                    <p className="hint">{t("team.removeHint")}</p>
                    <button className="btn btn-danger">{t("team.removeConfirm")} {who(m)}</button>
                  </form>
                </details>
              </div>
            ) : <span className="status neutral">{t(m.role === "site_head" ? "role.site_head" : "role.foreman")}</span>}
          </article>
        ))}
        {members.length === 0 && <p className="hint">{t("team.noMembers")}</p>}
      </section>

      {chief && (
        <section className="card">
          <h2 className="section-title"><Icon name="plus" />{t("team.inviteTitle")}</h2>
          <InviteForm site={siteId} org={orgId} lang={lang} roles={["foreman", "site_head", "chief"]} />
          <p className="hint">{t("team.chiefHint")}</p>
        </section>
      )}

      {memberInvites.length > 0 && (
        <section className="section">
          <h2 className="section-title"><Icon name="clock" />{t("team.pending")}</h2>
          {memberInvites.map((i) => (
            <article key={i.email + i.role} className="entry team-row">
              <span className="team-name">{i.email}
                <span className="hint">{t(i.role === "site_head" ? "role.site_head" : i.role === "chief" ? "role.chief" : "role.foreman")} · {t("team.expires")} {fmt.date(i.expires_at!.slice(0, 10), "medium")}</span>
              </span>
              {chief && (
                <div className="row">
                  <InviteForm site={siteId} org={orgId} lang={lang} roles={[i.role as "foreman" | "site_head" | "chief"]} fixed={{ email: i.email, lang: inviteLang(i) }} compact />
                  <form action={cancel}><input type="hidden" name="invite" value={i.id} />
                    <button className="btn btn-ghost">{t("team.cancel")}</button></form>
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      <section className="section">
        <h2 className="section-title"><Icon name="build" />{t("team.tasks")}</h2>
        <p className="hint">{t("team.tasksHint")}</p>
        {(tasks.data ?? []).map((a) => {
          const pending = invites.find((i) => i.task_id === a.id);
          return (
            <article key={a.id} className={"entry team-task" + (a.closed_at ? " closed" : "")}>
              <div className="row spread">
                <strong>{a.title}</strong>
                <form action={closeTask}>
                  <input type="hidden" name="task" value={a.id} /><input type="hidden" name="closed" value={a.closed_at ? "1" : "0"} />
                  {a.closed_at && <span className="status neutral" style={{ marginRight: 8 }}>{t("manage.closed")}</span>}
                  <button className="btn btn-ghost">{a.closed_at ? t("manage.reopen") : t("team.closeTask")}</button>
                </form>
              </div>
              {a.closed_at ? null : a.contractor_id ? (
                <div className="row">
                  <span className="status success">{contractorNames.get(a.contractor_id) || t("role.contractor")}</span>
                  <form action={unassign}><input type="hidden" name="task" value={a.id} />
                    <button className="btn btn-ghost">{t("team.unassign")}</button></form>
                </div>
              ) : (
                <>
                  {pending && (
                    <div className="row">
                      <span className="hint">{t("team.waitingFor")} {pending.email}</span>
                      <form action={cancel}><input type="hidden" name="invite" value={pending.id} />
                        <button className="btn btn-ghost">{t("team.cancel")}</button></form>
                    </div>
                  )}
                  <InviteForm key={"task-" + a.id} site={siteId} lang={lang} roles={["contractor"]} task={a.id}
                    fixed={pending ? { email: pending.email, lang: inviteLang(pending) } : undefined}
                    toggle={t("team.inviteContractor")} compact={!!pending} />
                </>
              )}
            </article>
          );
        })}
        <form action={addTask} className="card">
          <label className="field">
            <span className="label">{t("team.addTask")}</span>
            <input className="input" name="title" maxLength={200} required placeholder={t("team.taskPlaceholder")} />
          </label>
          <button className="btn btn-secondary"><Icon name="plus" />{t("team.addTask")}</button>
        </form>
      </section>
    </Shell>
  );
}
