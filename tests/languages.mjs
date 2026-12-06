import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { admin, ok, ids, signIn, resetReports, bkkToday } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const err = async (p) => (await p).error?.message ?? null;

before(() => resetReports());
after(() => resetReports());

async function entryWith(db, fields) {
  const rep = ok(await db.rpc("ensure_report", { p_site: ids.A, p_date: bkkToday() }));
  const entry = { id: randomUUID(), report_id: rep.id, site_id: ids.A, phase_id: ids.phA1, ...fields };
  const saved = await db.from("report_entries").upsert(entry);
  if (saved.error) return { error: saved.error };
  const a = { id: randomUUID(), entry_id: entry.id, site_id: ids.A, mime_type: "image/png", byte_size: png.length };
  ok(await db.from("attachments").insert(a));
  ok(await db.storage.from("report-files").upload(`${ids.A}/${entry.id}/${a.id}`, png, { contentType: "image/png" }));
  return { entry };
}

test("an entry in another language keeps its original and a back-translation of the exact Thai", async () => {
  const db = await signIn("foreman");
  // A non-Thai entry must say whether it was translated.
  assert.match((await entryWith(db, { description: "x", source_lang: "km", source_text: "x" })).error.message, /translation_check/);
  // A back-translation made from different Thai cannot be submitted.
  const stale = (await entryWith(db, {
    description: "เทคอนกรีต 3 ลบ.ม.", source_lang: "km", source_text: "ចាក់បេតុង 3 m3",
    translation_status: "translated", back_lang: "km", back_text: "ចាក់បេតុង 3 m3", back_of: "เทคอนกรีต 2 ลบ.ม.",
  })).entry;
  assert.match(await err(db.rpc("submit_entry", { p_entry: stale.id })), /translation_stale/);
  const good = (await entryWith(db, {
    description: "เทคอนกรีต 3 ลบ.ม.", source_lang: "km", source_text: "ចាក់បេតុង 3 m3",
    translation_status: "translated", back_lang: "km", back_text: "ចាក់បេតុង 3 m3", back_of: "เทคอนกรีต 3 ลบ.ม.",
  })).entry;
  ok(await db.rpc("submit_entry", { p_entry: good.id }));
  // Untranslatable text is still sent, flagged for a reviewer who knows the language.
  const failed = (await entryWith(db, {
    description: "ចាក់បេតុង", source_lang: "km", source_text: "ចាក់បេតុង", translation_status: "failed",
  })).entry;
  ok(await db.rpc("submit_entry", { p_entry: failed.id }));
  const chief = await signIn("chief");
  const rows = ok(await chief.from("report_entries").select("id,description,source_text,translation_status").in("id", [good.id, failed.id]));
  assert.deepEqual(rows.map((r) => r.translation_status).sort(), ["failed", "translated"]);
  await resetReports();
});

test("messages carry their language and a translation for the recipient", async () => {
  const [foreman, chief] = await Promise.all([signIn("foreman"), signIn("chief")]);
  const { entry } = await entryWith(foreman, { description: "เทพื้น" });
  ok(await foreman.rpc("submit_entry", { p_entry: entry.id }));
  ok(await chief.rpc("review_entry", {
    p_entry: entry.id, p_action: "needs_info", p_message: "ขอรูปเพิ่ม", p_lang: "th", p_tr: "សូមរូបបន្ថែម", p_tr_lang: "km",
  }));
  ok(await foreman.from("entry_comments").insert({
    entry_id: entry.id, site_id: ids.A, body: "បាទ ថ្ងៃស្អែក", body_lang: "km", body_tr: "ครับ พรุ่งนี้", tr_lang: "th",
  }));
  const thread = ok(await chief.from("entry_comments").select("kind,body,body_lang,body_tr,tr_lang").eq("entry_id", entry.id).order("created_at"));
  assert.deepEqual(thread.map((c) => [c.kind, c.body_lang, c.tr_lang]), [["needs_info", "th", "km"], ["comment", "km", "th"]]);
  assert.ok(await err(foreman.from("entry_comments").insert({ entry_id: entry.id, site_id: ids.A, body: "x", body_lang: "fr" })));
  await resetReports();
});

test("people choose their own screen and review languages", async () => {
  const foreman = await signIn("foreman");
  const me = ok(await foreman.auth.getUser()).user.id;
  ok(await foreman.from("profiles").update({ ui_lang: "km", review_lang: "en" }).eq("id", me));
  assert.ok(await err(foreman.from("profiles").update({ ui_lang: "fr" }).eq("id", me)));
  const other = ok(await foreman.from("profiles").update({ ui_lang: "lo" }).neq("id", me).select());
  assert.equal(other.length, 0);
  ok(await admin().from("profiles").update({ ui_lang: "th", review_lang: null }).eq("id", me));
});
