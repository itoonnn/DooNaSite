import { createClient } from "@/lib/supabase/server";
import { isLang } from "@/lib/i18n";
import { translate } from "@/lib/translate";

// Signed-in users only; the provider key never leaves the server.
export async function POST(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (!data.user) return Response.json({ ok: false, reason: "unauthorized" }, { status: 401, headers });
  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text : "";
  if (!isLang(body?.from) || !isLang(body?.to) || !text.trim() || text.length > 4000)
    return Response.json({ ok: false, reason: "invalid" }, { status: 400, headers });
  return Response.json(await translate(text, body.from, body.to), { headers });
}
