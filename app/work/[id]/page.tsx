import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
export default async function Work({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = await createClient();
  const { data } = await db
    .from("assignments")
    .select("id,title")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  return (
    <section>
      <a href="/workspace">ไซต์ของคุณ</a>
      <h1>{data.title}</h1>
      <a href={"/api/files/" + data.id}>เปิดไฟล์แนบ</a>
    </section>
  );
}
