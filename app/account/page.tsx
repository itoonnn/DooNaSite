import Link from "next/link";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLang, LANG_NAMES, LANGS } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { isManager, session, staffSites } from "@/lib/data";
import { getLang, getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Shell } from "../_components/Shell";
import { SiteCover } from "../_components/SiteCover";

export default async function Account() {
  const t = await getT();
  const { db, user } = await session();
  const [sites, profile, heads] = await Promise.all([
    staffSites(),
    db.from("profiles").select("display_name,review_lang").eq("id", user.id).maybeSingle(),
    db.from("org_heads").select("org_id").eq("user_id", user.id),
  ]);
  const managed = sites.filter((s) => isManager(s.role));
  const lang = await getLang();
  async function setLanguage(form: FormData) {
    "use server";
    const { db, user } = await session();
    const ui = form.get("ui_lang"), review = form.get("review_lang");
    if (isLang(ui)) {
      (await cookies()).set("lang", ui, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
      await db.from("profiles").update({ ui_lang: ui, review_lang: isLang(review) ? review : ui }).eq("id", user.id);
    }
    revalidatePath("/", "layout");
    redirect("/account");
  }
  async function logout() {
    "use server";
    const db = await createClient();
    const { error } = await db.auth.signOut({ scope: "local" });
    revalidatePath("/account");
    redirect(error ? "/auth/error" : "/auth/login");
  }
  async function rename(form: FormData) {
    "use server";
    const { db, user } = await session();
    const name = String(form.get("name") ?? "").trim();
    if (name) await db.from("profiles").update({ display_name: name }).eq("id", user.id);
    revalidatePath("/account");
    redirect("/account");
  }
  return (
    <Shell active="/account" title={t("account.title")}>
      <section className="card">
        <div className="row">
          <span className="empty-icon"><Icon name="user" size={26} /></span>
          <div>
            <strong>{profile.data?.display_name ?? user.email}</strong>
            <p className="muted">{user.email}</p>
            <p className="muted">
              {sites.map((s) => `${s.name} · ${t(("role." + s.role) as "role.chief")}`).join(", ") || t("today.noSites")}
            </p>
          </div>
        </div>
        <form action={rename} className="comment-form">
          <label className="field">
            <span className="hint">{t("account.name")}</span>
            <input className="input" name="name" defaultValue={profile.data?.display_name ?? ""} maxLength={60} required />
          </label>
          <button className="btn btn-secondary">{t("manage.save")}</button>
        </form>
      </section>

      {(managed.length > 0 || (heads.data ?? []).length > 0) && (
        <section className="section">
          <h2 className="section-title">{t("manage.sites")}</h2>
          {managed.map((s) => (
            <Link key={s.id} className="link-row" href={`/sites/${s.id}/settings`}>
              <SiteCover size="avatar" name={s.name} seed={s.id} coverUrl={s.cover} />
              <span style={{ flex: 1 }}><strong>{s.name}</strong><br /><span className="muted">{s.project}</span></span>
              <Icon className="chev" name="gear" />
            </Link>
          ))}
          {(heads.data ?? []).length > 0 && (
            <>
              <Link className="btn btn-secondary btn-block" href="/sites/new"><Icon name="plus" />{t("manage.newSite")}</Link>
              <Link className="btn btn-ghost btn-block" href="/projects"><Icon name="flag" />{t("projects.title")}</Link>
            </>
          )}
        </section>
      )}

      <form action={setLanguage} className="card">
        <label className="field">
          <span className="label">{t("lang.screen")}</span>
          <select className="select" name="ui_lang" defaultValue={lang}>
            {LANGS.map((l) => <option key={l} value={l} lang={l}>{LANG_NAMES[l]}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="label">{t("lang.review")}</span>
          <select className="select" name="review_lang" defaultValue={profile.data?.review_lang ?? lang}>
            {LANGS.map((l) => <option key={l} value={l} lang={l}>{LANG_NAMES[l]}</option>)}
          </select>
        </label>
        <button className="btn btn-secondary">{t("manage.save")}</button>
      </form>
      <form action={logout}>
        <button className="btn btn-danger btn-block">{t("account.logout")}</button>
      </form>
    </Shell>
  );
}
