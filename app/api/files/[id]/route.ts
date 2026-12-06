import { createClient } from "@/lib/supabase/server";
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const db = await createClient();
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const { data } = await db
    .from("assignments")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!data) return new Response(null, { status: 404, headers });
  const file = await db.storage
    .from("work-files")
    .download(data.id + "/brief.txt");
  if (file.error) return new Response(null, { status: 404, headers });
  return new Response(file.data, {
    headers: {
      ...headers,
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": "attachment; filename=brief.txt",
    },
  });
}
