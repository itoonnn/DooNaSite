import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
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
    <section>
      <h1>ตั้งรหัสผ่านใหม่</h1>
      <form action={save}>
        <label>
          รหัสผ่านใหม่
          <input
            name="password"
            type="password"
            minLength={12}
            required
            autoComplete="new-password"
          />
        </label>
        <button>บันทึก</button>
      </form>
    </section>
  );
}
