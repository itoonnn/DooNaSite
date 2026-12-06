"use client";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { Mark } from "@/lib/icons";
const labels = {
  th: [
    "เข้าสู่ระบบ",
    "อีเมล",
    "รหัสผ่าน",
    "เข้าสู่ระบบด้วย Google",
    "กู้บัญชี",
    "ตรวจสอบอีเมลของคุณ",
    "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง",
  ],
  en: [
    "Sign in",
    "Email",
    "Password",
    "Sign in with Google",
    "Reset password",
    "Check your email",
    "Unable to continue. Please try again.",
  ],
  km: [
    "ចូលគណនី",
    "អ៊ីមែល",
    "ពាក្យសម្ងាត់",
    "ចូលដោយ Google",
    "កំណត់ពាក្យសម្ងាត់ឡើងវិញ",
    "ពិនិត្យអ៊ីមែល",
    "សូមព្យាយាមម្តងទៀត",
  ],
  my: [
    "အကောင့်ဝင်ရန်",
    "အီးမေးလ်",
    "စကားဝှက်",
    "Google ဖြင့်ဝင်ရန်",
    "စကားဝှက်ပြန်သတ်မှတ်ရန်",
    "အီးမေးလ်စစ်ဆေးပါ",
    "ထပ်မံကြိုးစားပါ",
  ],
  lo: [
    "ເຂົ້າລະບົບ",
    "ອີເມວ",
    "ລະຫັດຜ່ານ",
    "ເຂົ້າດ້ວຍ Google",
    "ກູ້ບັນຊີ",
    "ກວດອີເມວ",
    "ກະລຸນາລອງໃໝ່",
  ],
};
export default function Login() {
  const [lang, language] = useState<keyof typeof labels>("th"),
    [message, show] = useState(""),
    [busy, wait] = useState(false);
  const l = labels[lang];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const mode = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)
      ?.value;
    wait(true);
    show("");
    try {
      const db = createClient(),
        email = String(form.get("email")),
        password = String(form.get("password")),
        callback = location.origin + "/auth/callback";
      if (mode === "google") {
        const response = await fetch(
          process.env.NEXT_PUBLIC_SUPABASE_URL + "/auth/v1/settings",
          { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! } },
        );
        if (!response.ok) throw new Error("auth_unavailable");
        const settings = await response.json();
        if (!settings.external?.google) {
          show(lang === "th"
            ? "Google ยังไม่พร้อมใช้งาน กรุณาให้ผู้ดูแลตั้งค่า Google Sign-In"
            : "Google sign-in is not configured. Contact your administrator.");
          return;
        }
        const { error } = await db.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: callback },
        });
        if (error) throw error;
        return;
      }
      if (mode === "reset") {
        const { error } = await db.auth.resetPasswordForEmail(email, {
          redirectTo: callback + "?flow=recovery",
        });
        if (error) throw error;
        show(l[5]);
        return;
      }
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      location.assign("/workspace");
    } catch (error) {
      const code = (error as { code?: string }).code;
      show(lang === "th"
        ? code === "invalid_credentials"
          ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง บัญชีทดลองต้องใช้รหัสผ่านที่จัดไว้ให้"
          : error instanceof TypeError || (error instanceof Error && error.message === "auth_unavailable")
            ? "เชื่อมต่อระบบเข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง"
            : l[6]
        : l[6]);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="auth" lang={lang}>
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
        <span className="muted">ดูหน้าไซต์ · อยู่ไหนก็ดูหน้าไซต์ได้</span>
      </div>
      <section className="card auth-card">
        <div className="row spread">
          <h1 className="section-title">{l[0]}</h1>
          <select
            className="select"
            style={{ width: "auto" }}
            aria-label="ภาษา / Language"
            value={lang}
            onChange={(e) => language(e.target.value as keyof typeof labels)}
          >
            {Object.entries({
              th: "ไทย",
              en: "English",
              km: "ខ្មែរ",
              my: "မြန်မာ",
              lo: "ລາວ",
            }).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <form onSubmit={submit} className="section">
          <label className="field">
            <span className="label">{l[1]}</span>
            <input className="input" name="email" type="email" autoComplete="username" required />
          </label>
          <label className="field">
            <span className="label">{l[2]}</span>
            <input className="input" name="password" type="password" autoComplete="current-password" />
          </label>
          <button className="btn btn-block" disabled={busy} value="login">
            {l[0]}
          </button>
          <div className="divider">หรือ</div>
          <button className="btn btn-secondary btn-block" disabled={busy} value="google" formNoValidate>
            {l[3]}
          </button>
          <button className="btn btn-ghost btn-block" disabled={busy} value="reset">
            {l[4]}
          </button>
        </form>
        <p className={message ? "notice attention" : "visually-hidden"} role="status">{message}</p>
      </section>
    </main>
  );
}
