import { createClient } from "@/lib/supabase/server";
import { privateDownload } from "@/lib/storage";
import { imageResponse, widthOf } from "@/lib/media";

// Contractor update photos, checked on every request like report photos.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 404, headers });
  const db = await createClient();
  const { data } = await db.from("task_files").select("storage_path,mime_type").eq("id", id).maybeSingle();
  if (!data) return new Response(null, { status: 404, headers });
  const body = await privateDownload(db, "task-files", data.storage_path);
  if (!body) return new Response(null, { status: 404, headers });
  // ?w=320|640|1080 returns a small JPEG for lists; no width returns the original.
  return imageResponse(body, data.mime_type, widthOf(req), headers);
}
