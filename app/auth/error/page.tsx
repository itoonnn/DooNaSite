import { Icon, Mark } from "@/lib/icons";
import { getT } from "@/lib/lang";

export default async function ErrorPage() {
  const t = await getT();
  return (
    <main className="auth">
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
      </div>
      <section className="card auth-card">
        <h1 className="section-title">{t("auth.failedTitle")}</h1>
        <p className="notice attention"><Icon name="alert" />{t("auth.failedBody")}</p>
        <a className="btn btn-block" href="/auth/login">{t("auth.back")}</a>
      </section>
    </main>
  );
}
