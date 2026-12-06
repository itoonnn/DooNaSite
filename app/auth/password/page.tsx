import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Mark } from "@/lib/icons";

export default function Password() {
  async function save(form: FormData) {
    "use server";
    const db = await createClient();
    const { error } = await db.auth.updateUser({
      password: String(form.get("password")),
    });
    redirect(error ? "/auth/error" : "/workspace");
  }
  return (
    <main className="auth">
      <div className="auth-brand">
        <Mark size={56} />
        <span className="brand-name">DooNaSite</span>
      </div>
      <section className="card auth-card">
        <h1 className="section-title">ตั้งรหัสผ่านใหม่</h1>
        <form action={save} className="section">
          <label className="field">
            <span className="label">รหัสผ่านใหม่</span>
            <input className="input" name="password" type="password" minLength={12} required autoComplete="new-password" />
            <span className="hint">อย่างน้อย 12 ตัวอักษร</span>
          </label>
          <button className="btn btn-block">บันทึก</button>
        </form>
      </section>
    </main>
  );
}
