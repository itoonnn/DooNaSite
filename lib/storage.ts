import type { SupabaseClient } from "@supabase/supabase-js";

// Downloads a private object with the caller's token, bypassing the hosted
// Storage CDN. The CDN caches authenticated responses per token (Vary:
// Authorization), so the SDK's stable URL can keep serving a file for a while
// after access is revoked; a unique query string forces a fresh policy check.
export async function privateDownload(db: SupabaseClient, bucket: string, path: string) {
  const { data } = await db.auth.getSession();
  if (!data.session) return null;
  const objectPath = path.split("/").map(encodeURIComponent).join("/");
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/authenticated/${bucket}/${objectPath}?fresh=${crypto.randomUUID()}`,
    {
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      },
      cache: "no-store",
    },
  );
  return res.ok && res.body ? res.body : null;
}
