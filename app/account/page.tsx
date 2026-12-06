import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { session, staffSites } from "@/lib/data";
import { t } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { Shell } from "../_components/Shell";

export default async function Account() {
  const { user } = await session();
  const sites = await staffSites();
  async function logout() {
    "use server";
    const db = await createClient();
    const { error } = await db.auth.signOut({ scope: "local" });
    redirect(error ? "/auth/error" : "/auth/login");
  }
  return (
    <Shell active="/account" title={t("account.title")}>
      <section className="card">
        <div className="row">
          <span className="empty-icon"><Icon name="user" size={26} /></span>
          <div>
            <strong>{user.email}</strong>
            <p className="muted">
              {sites.map((s) => `${s.name} · ${t(("role." + s.role) as "role.chief")}`).join(", ") || t("today.noSites")}
            </p>
          </div>
        </div>
      </section>
      <section className="card">
        <span className="label">{t("account.language")}</span>
        <p>ไทย</p>
        <p className="hint">{t("account.languageSoon")}</p>
      </section>
      <form action={logout}>
        <button className="btn btn-danger btn-block">{t("account.logout")}</button>
      </form>
    </Shell>
  );
}
