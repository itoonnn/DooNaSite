import { createClient } from "@/lib/supabase/server";
import { NextRequest } from "next/server";
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams,
    db = await createClient();
  const code = p.get("code"),
    hash = p.get("token_hash"),
    type = p.get("type");
  const result = code
    ? await db.auth.exchangeCodeForSession(code)
    : hash && (type === "invite" || type === "recovery")
      ? await db.auth.verifyOtp({ token_hash: hash, type })
      : null;
  const destination =
    result && !result.error
      ? type === "recovery" || p.get("flow") === "recovery" || type === "invite"
        ? "/auth/password"
        : "/workspace"
      : "/auth/error";
  return new Response(null, {
    status: 303,
    headers: { Location: destination, "Cache-Control": "private, no-store" },
  });
}
