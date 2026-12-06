import { createClient } from "@supabase/supabase-js";
export const ids = Object.fromEntries(
  ["org", "foreign", "A", "B", "C", "a1", "a2", "b1", "c1"].map((name, i) => [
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
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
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
export async function signIn(role) {
  const db = client();
  ok(await db.auth.signInWithPassword({ email: email(role), password }));
  return db;
}
