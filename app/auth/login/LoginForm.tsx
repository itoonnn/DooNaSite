"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { LANG_NAMES, LANGS, translator, type Lang } from "@/lib/i18n";
import { Mark } from "@/lib/icons";

// Language is chosen before signing in and kept in a cookie for every later page.
export default function LoginForm({ initialLang }: { initialLang: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [message, show] = useState("");
  const [busy, wait] = useState(false);
  const t = translator(lang);

  function pickLang(next: Lang) {
    setLang(next);
    document.cookie = `lang=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const mode = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value;
    wait(true);
    show("");
    try {
      const db = createClient(),
        email = String(form.get("email")),
        password = String(form.get("password")),
        callback = location.origin + "/auth/callback";
      if (mode === "google") {
        const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/auth/v1/settings", {
          headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
        });
        if (!response.ok) throw new Error("auth_unavailable");
        const settings = await response.json();
        if (!settings.external?.google) {
          show(t("auth.googleOff"));
          return;
        }
        const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback } });
        if (error) throw error;
        return;
      }
      if (mode === "reset") {
        const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: callback + "?flow=recovery" });
        if (error) throw error;
        show(t("auth.checkEmail"));
        return;
      }
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      location.assign("/workspace");
    } catch (error) {
      const code = (error as { code?: string }).code;
      show(code === "invalid_credentials" ? t("auth.invalid")
        : error instanceof TypeError || (error instanceof Error && error.message === "auth_unavailable")
          ? t("auth.unavailable") : t("auth.error"));
    } finally {
      wait(false);
    }
  }

  return (
    <main className="auth" lang={lang}>
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
        <span className="muted">{t("app.thai")} · {t("app.tagline")}</span>
      </div>
      <div className="lang-pick" role="radiogroup" aria-label={t("lang.pick")}>
        {LANGS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={l === lang} lang={l}
            className={"lang-chip" + (l === lang ? " on" : "")} onClick={() => pickLang(l)}>
            {LANG_NAMES[l]}
          </button>
        ))}
      </div>
      <section className="card auth-card">
        <h1 className="section-title">{t("auth.signIn")}</h1>
        <form onSubmit={submit} className="section">
          <label className="field">
            <span className="label">{t("auth.email")}</span>
            <input className="input" name="email" type="email" autoComplete="username" required />
          </label>
          <label className="field">
            <span className="label">{t("auth.password")}</span>
            <input className="input" name="password" type="password" autoComplete="current-password" />
          </label>
          <button className="btn btn-block" disabled={busy} value="login">{t("auth.signIn")}</button>
          <div className="divider">{t("auth.or")}</div>
          <button className="btn btn-secondary btn-block" disabled={busy} value="google" formNoValidate>{t("auth.google")}</button>
          <button className="btn btn-ghost btn-block" disabled={busy} value="reset">{t("auth.reset")}</button>
        </form>
        <p className={message ? "notice attention" : "visually-hidden"} role="status">{message}</p>
      </section>
    </main>
  );
}
