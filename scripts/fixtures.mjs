import { createClient } from "@supabase/supabase-js";
export const ids = Object.fromEntries(
  // Append only: existing positions keep their UUIDs.
  [
    "org", "foreign", "A", "B", "C", "a1", "a2", "b1", "c1",
    "projDemo", "projForeign", "phA1", "phA2", "phB1", "phC1", "phAClosed", "phA3", "phB2",
  ].map((name, i) => [
    name,
    "10000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
  ]),
);
export const roles = [
  "foreman",
  "sitehead",
  "chief",
  "contractor",
  "waiting",
  "mixed",
];
export const email = (r) => "phase1-" + r + "@example.test";
export const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
// Loopback only, unless FIXTURES_ALLOW_REMOTE names this exact host (staging demo data).
if (!url || !(["localhost", "127.0.0.1"].includes(new URL(url).hostname)
    || process.env.FIXTURES_ALLOW_REMOTE === new URL(url).host))
  throw Error("Fixtures require loopback Supabase");
export const password = process.env.TEST_PASSWORD;
if (!password || password.length < 12)
  throw Error("Set TEST_PASSWORD (12+ characters)");
export const client = (
  key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
) =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
export const admin = () =>
  client(
    process.env.SUPABASE_SECRET_KEY ||
      (() => {
        throw Error("Missing local admin key");
      })(),
  );
export function ok(r) {
  if (r.error) throw Error(r.error.message);
  return r.data;
}
// Removes every daily report (and its photos) on the fixture sites.
export async function resetReports(db = admin()) {
  // Deletes every report on the fixture sites. Off-machine databases (staging)
  // may hold reports people entered, so wiping them needs an explicit opt-in.
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) && process.env.FIXTURES_ALLOW_RESET !== "yes")
    throw Error("Refusing to delete reports on a non-loopback database; set FIXTURES_ALLOW_RESET=yes to allow");
  const sites = [ids.A, ids.B, ids.C];
  // Local native Supabase starts storage lazily (~15 s); wake it before tests.
  ok(await db.storage.from("report-files").list("", { limit: 1 }));
  const files = ok(
    await db.from("attachments").select("storage_path").in("site_id", sites),
  ).map((a) => a.storage_path);
  if (files.length) ok(await db.storage.from("report-files").remove(files));
  ok(await db.from("followups").delete().in("site_id", sites));
  ok(await db.from("daily_reports").delete().in("site_id", sites));
}
export const bkkToday = () =>
  new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// Reads a private object the way the app does: with the caller's token and a
// unique URL, so a hosted CDN cache cannot answer for a revoked user.
export async function freshDownload(db, bucket, path) {
  const token = (await db.auth.getSession()).data.session?.access_token;
  const res = await fetch(
    url + "/storage/v1/object/authenticated/" + bucket + "/" + path + "?fresh=" + crypto.randomUUID(),
    { headers: { Authorization: "Bearer " + token, apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } },
  );
  return res.ok ? await res.text() : null;
}
export async function signIn(role) {
  const db = client();
  ok(await db.auth.signInWithPassword({ email: email(role), password }));
  return db;
}
