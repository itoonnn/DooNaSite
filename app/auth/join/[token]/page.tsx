import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getT } from "@/lib/lang";
import { Icon, Mark } from "@/lib/icons";
import type { MessageKey } from "@/lib/i18n";

type Invite = { email: string; site_name: string; role: string; task: string | null; lang: string; expired: boolean };

async function lookup(token: string): Promise<Invite | null> {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin.rpc("invite_by_token", { p_token: token });
  return (data as Invite[] | null)?.[0] ?? null;
}

// Opening an invite link: the link itself proves the address (the inviter sent
// it to that person), so the account is created already confirmed and the
// invite is claimed on the first screen. Existing accounts just sign in.
export default async function Join({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ e?: string }>;
}) {
  const t = await getT();
  const [{ token }, { e }] = await Promise.all([params, searchParams]);
  const invite = await lookup(token);
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const signedIn = (claims?.claims?.email as string | undefined)?.toLowerCase();

  if (invite && !invite.expired && signedIn === invite.email) redirect("/workspace");

  async function join(form: FormData) {
    "use server";
    const found = await lookup(token);
    if (!found || found.expired) redirect(`/auth/join/${token}?e=gone`);
    const password = String(form.get("password") ?? "");
    if (password.length < 12) redirect(`/auth/join/${token}?e=short`);
    const admin = createAdminClient()!;
    const created = await admin.auth.admin.createUser({ email: found.email, password, email_confirm: true });
    if (created.error) {
      redirect(`/auth/join/${token}?e=${created.error.code === "email_exists" ? "exists" : "failed"}`);
    }
    const db = await createClient();
    const { error } = await db.auth.signInWithPassword({ email: found.email, password });
    redirect(error ? `/auth/join/${token}?e=failed` : "/workspace");
  }

  async function switchAccount() {
    "use server";
    const db = await createClient();
    await db.auth.signOut({ scope: "local" });
    redirect(`/auth/join/${token}`);
  }

  const errorKey: Record<string, MessageKey> = {
    short: "auth.newPasswordHint", exists: "join.exists", failed: "auth.error", gone: "join.gone",
  };

  return (
    <main className="auth">
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
      </div>
      <section className="card auth-card">
        {!invite || invite.expired ? (
          <>
            <h1 className="section-title">{t("join.gone")}</h1>
            <p className="hint">{t("join.goneHint")}</p>
            <Link className="btn btn-secondary btn-block" href="/auth/login">{t("auth.back")}</Link>
          </>
        ) : signedIn ? (
          <>
            <h1 className="section-title">{t("join.otherAccount")}</h1>
            <p className="hint">{t("join.otherAccountHint")} <strong>{invite.email}</strong></p>
            <form action={switchAccount}>
              <button className="btn btn-secondary btn-block">{t("account.logout")}</button>
            </form>
          </>
        ) : (
          <>
            <p className="eyebrow">{invite.site_name}</p>
            <h1 className="section-title">{t("join.title")}</h1>
            <p className="join-role">
              <Icon name={invite.role === "contractor" ? "build" : "people"} />
              {t(invite.role === "site_head" ? "role.site_head" : invite.role === "contractor" ? "role.contractor" : invite.role === "chief" ? "role.chief" : "role.foreman")}
              {invite.task && <> · {invite.task}</>}
            </p>
            {e && errorKey[e] && <p className="notice error" role="alert"><Icon name="alert" />{t(errorKey[e])}</p>}
            {e === "exists" ? (
              <Link className="btn btn-block" href="/auth/login">{t("auth.signIn")}</Link>
            ) : (
              <form action={join} className="section">
                <label className="field">
                  <span className="label">{t("auth.email")}</span>
                  <input className="input" value={invite.email} readOnly autoComplete="username" name="email" />
                </label>
                <label className="field">
                  <span className="label">{t("join.password")}</span>
                  <input className="input" name="password" type="password" minLength={12} required autoComplete="new-password" />
                  <span className="hint">{t("auth.newPasswordHint")}</span>
                </label>
                <button className="btn btn-block">{t("join.start")}</button>
              </form>
            )}
            <p className="hint">{t("join.haveAccount")} <Link href="/auth/login">{t("auth.signIn")}</Link></p>
          </>
        )}
      </section>
    </main>
  );
}
