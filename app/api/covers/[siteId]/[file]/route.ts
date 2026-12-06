import { createClient } from "@/lib/supabase/server";
import { privateDownload } from "@/lib/storage";

const types: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

// Site covers are private to the site's team; storage RLS decides on every request.
export async function GET(_req: Request, { params }: { params: Promise<{ siteId: string; file: string }> }) {
  const { siteId, file } = await params;
  const headers = { "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" };
  const ext = file.split(".").pop() ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(siteId) || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(file))
    return new Response(null, { status: 404, headers });
  const body = await privateDownload(await createClient(), "site-covers", `${siteId}/${file}`);
  if (!body) return new Response(null, { status: 404, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": types[ext.toLowerCase()] } });
}
