import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
export default async function Workspace() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/auth/login");
  const { error } = await db.rpc("accept_invites");
  if (error) throw Error("ไม่สามารถตรวจคำเชิญได้");
  const sites = await db.from("sites").select("id,name").order("name");
  const tasks = await db
    .from("assignments")
    .select("id,site_id,title")
    .order("title");
  if (sites.error || tasks.error) throw Error("ไม่สามารถโหลดไซต์ได้");
  async function logout() {
    "use server";
    const db = await createClient();
    const { error } = await db.auth.signOut({ scope: "local" });
    redirect(error ? "/auth/error" : "/auth/login");
  }
  return (
    <>
      <h1>ไซต์ของคุณ</h1>
      <p>{user.email}</p>
      {!sites.data.length && <p>รอรับสิทธิ์จากผู้ดูแล</p>}
      {sites.data.map((s) => (
        <article key={s.id}>
          <h2>{s.name}</h2>
          {tasks.data
            .filter((t) => t.site_id === s.id)
            .map((t) => (
              <p key={t.id}>
                <a href={"/work/" + t.id}>{t.title}</a>
              </p>
            ))}
        </article>
      ))}
      <form action={logout}>
        <button>ออกจากระบบ / เปลี่ยนบัญชี</button>
      </form>
    </>
  );
}
