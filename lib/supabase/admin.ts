// Service-role client for the few server steps that need it (reading an
// invite by its link token, creating the invited account). Server only: the
// secret key must never reach the browser, so this module refuses to load there.
import { createClient } from "@supabase/supabase-js";

export function createAdminClient() {
  if (typeof window !== "undefined") throw Error("admin client is server-only");
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
