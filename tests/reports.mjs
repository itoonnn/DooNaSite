import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { admin, ok, ids, signIn, resetReports, bkkToday } from "../scripts/fixtures.mjs";

// 1x1 PNG
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const today = bkkToday();
const shift = (days) =>
  new Date(Date.parse(today + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10);

before(() => resetReports());
after(() => resetReports());

async function report(db, site = ids.A, date = today) {
  return ok(await db.rpc("ensure_report", { p_site: site, p_date: date }));
}
async function draft(db, rep, extra = {}) {
  const entry = {
    id: randomUUID(),
    report_id: rep.id,
    site_id: rep.site_id,
    phase_id: rep.site_id === ids.A ? ids.phA1 : ids.phB1,
    description: "เทคอนกรีตฐานราก F1 จำนวน 3 ลบ.ม.",
    ...extra,
  };
  ok(await db.from("report_entries").upsert(entry));
  return entry;
}
async function photo(db, entry, upload = true) {
  const a = { id: randomUUID(), entry_id: entry.id, site_id: entry.site_id, mime_type: "image/png", byte_size: png.length };
  ok(await db.from("attachments").upsert(a, { onConflict: "id", ignoreDuplicates: true }));
  const path = entry.site_id + "/" + entry.id + "/" + a.id;
  if (upload) ok(await db.storage.from("report-files").upload(path, png, { contentType: "image/png" }));
  return { ...a, path };
}
const code = async (p) => {
  const r = await p;
  return r.error?.message ?? null;
};

test("two people on the same site and day share one report and keep both entries", async () => {
  const [a, b, chief] = await Promise.all([signIn("foreman"), signIn("mixed"), signIn("chief")]);
  const [ra, rb] = await Promise.all([report(a), report(b)]);
  assert.equal(ra.id, rb.id);
  const ea = await draft(a, ra), eb = await draft(b, rb, { phase_id: ids.phA2 });
  await photo(a, ea);
  await photo(b, eb);
  // Drafts are private to their author until submitted.
  assert.deepEqual(ok(await a.from("report_entries").select("id")).map((e) => e.id), [ea.id]);
  assert.deepEqual(ok(await chief.from("report_entries").select("id")), []);
  // Sending the first entry marks the day's report as submitted.
  ok(await a.rpc("submit_entry", { p_entry: ea.id }));
  assert.equal(ok(await chief.from("daily_reports").select("status").eq("id", ra.id))[0].status, "submitted");
  ok(await b.rpc("submit_entry", { p_entry: eb.id }));
  const seen = ok(await chief.from("report_entries").select("id,phase_name,status").eq("report_id", ra.id));
  assert.equal(seen.length, 2);
  assert.deepEqual(seen.map((e) => e.phase_name).sort(), ["งานฐานราก", "งานโครงสร้าง"]);
  assert.equal(ok(await a.rpc("submit_report", { p_report: ra.id })).status, "submitted");
  const rev = ok(await chief.from("report_revisions").select("revision,reason,snapshot")
    .eq("report_id", ra.id).order("revision"));
  assert.deepEqual(rev.map((r) => r.reason), ["submit", "add_entry"]);
  assert.equal(rev[1].snapshot.entries.length, 2);
  // The chief opens a submitted photo; a site head of another site cannot.
  const path = ok(await chief.from("attachments").select("storage_path").eq("entry_id", ea.id))[0].storage_path;
  assert.ok(!(await chief.storage.from("report-files").download(path)).error);
  const other = await signIn("sitehead");
  assert.ok((await other.storage.from("report-files").download(path)).error);
  await resetReports();
});

test("retries do not duplicate entries, photos or files", async () => {
  const db = await signIn("foreman");
  const rep = await report(db);
  const entry = await draft(db, rep);
  ok(await db.from("report_entries").upsert({ ...entry, description: "แก้คำบรรยายแล้ว" }));
  const a = await photo(db, entry);
  ok(await db.from("attachments").upsert(
    { id: a.id, entry_id: a.entry_id, site_id: a.site_id, mime_type: a.mime_type, byte_size: a.byte_size },
    { onConflict: "id", ignoreDuplicates: true },
  ));
  const again = await db.storage.from("report-files").upload(a.path, png, { contentType: "image/png" });
  assert.ok(again.error, "second upload of the same path is refused, not duplicated");
  ok(await db.rpc("submit_entry", { p_entry: entry.id }));
  ok(await db.rpc("submit_entry", { p_entry: entry.id }));
  const svc = admin();
  assert.equal(ok(await svc.from("report_entries").select("id").eq("report_id", rep.id)).length, 1);
  assert.equal(ok(await svc.from("attachments").select("id").eq("entry_id", entry.id)).length, 1);
  assert.equal(ok(await svc.from("report_entries").select("description").eq("id", entry.id))[0].description, "แก้คำบรรยายแล้ว");
  // Submitted entries are locked for the author.
  assert.ok(await code(db.from("report_entries").upsert({ ...entry, description: "x" })));
  await resetReports();
});

test("an entry is not submitted until text and every photo are on the server", async () => {
  const db = await signIn("foreman");
  const rep = await report(db);
  const none = await draft(db, rep);
  assert.match(await code(db.rpc("submit_entry", { p_entry: none.id })), /photo_required/);
  await photo(db, none, false);
  assert.match(await code(db.rpc("submit_entry", { p_entry: none.id })), /files_incomplete/);
  const blank = await draft(db, rep, { description: "  " });
  await photo(db, blank);
  assert.match(await code(db.rpc("submit_entry", { p_entry: blank.id })), /description_required/);
  assert.match(await code(db.rpc("submit_report", { p_report: rep.id })), /entries_required/);
  assert.equal(ok(await admin().from("daily_reports").select("status").eq("id", rep.id))[0].status, "open");
  await resetReports();
});

test("users cannot open or write reports outside their sites", async () => {
  const head = await signIn("sitehead"), contractor = await signIn("contractor"), foreman = await signIn("foreman");
  assert.match(await code(head.rpc("ensure_report", { p_site: ids.A, p_date: today })), /row-level security|forbidden/);
  assert.match(await code(contractor.rpc("ensure_report", { p_site: ids.A, p_date: today })), /row-level security|forbidden/);
  assert.match(await code(foreman.rpc("ensure_report", { p_site: ids.C, p_date: today })), /row-level security|forbidden/);
  const rep = await report(foreman);
  const entry = await draft(foreman, rep);
  await photo(foreman, entry);
  ok(await foreman.rpc("submit_entry", { p_entry: entry.id }));
  for (const db of [head, contractor]) {
    assert.deepEqual(ok(await db.from("daily_reports").select("id").eq("site_id", ids.A)), []);
    assert.deepEqual(ok(await db.from("report_entries").select("id")), []);
    assert.deepEqual(ok(await db.from("attachments").select("id")), []);
  }
  // Writing into another site's report, or into another's entry, fails.
  assert.ok(await code(head.from("report_entries").insert({ id: randomUUID(), report_id: rep.id, site_id: ids.A, phase_id: ids.phA1, description: "x" })));
  assert.ok(await code(head.rpc("submit_report", { p_report: rep.id })));
  // Uploading to a path without an owned attachment row is refused.
  const stray = ids.A + "/" + entry.id + "/" + randomUUID();
  assert.ok((await foreman.storage.from("report-files").upload(stray, png, { contentType: "image/png" })).error);
  await resetReports();
});

test("phases, dates and ids are enforced by the database", async () => {
  const db = await signIn("foreman");
  const rep = await report(db);
  assert.match(await code(db.from("report_entries").insert({ id: randomUUID(), report_id: rep.id, site_id: ids.A, phase_id: ids.phB1, description: "x" })), /phase_mismatch/);
  assert.match(await code(db.from("report_entries").insert({ id: randomUUID(), report_id: rep.id, site_id: ids.A, phase_id: ids.phAClosed, description: "x" })), /phase_mismatch/);
  const entry = await draft(db, rep);
  assert.ok(await code(db.from("report_entries").update({ site_id: ids.B }).eq("id", entry.id)));
  assert.ok(await code(db.from("report_entries").update({ status: "submitted" }).eq("id", entry.id)));
  assert.ok(await code(db.rpc("ensure_report", { p_site: ids.A, p_date: shift(1) })), "future day");
  assert.ok(await code(db.rpc("ensure_report", { p_site: ids.A, p_date: shift(-8) })), "older than 7 days");
  assert.equal(ok(await db.rpc("ensure_report", { p_site: ids.A, p_date: shift(-7) })).work_date, shift(-7));
  await resetReports();
});

test("site covers and phase icons are constrained to safe values", async () => {
  const svc = admin();
  for (const bad of ["javascript:alert(1)", "http://example.com/x.png", "//evil.test/x.png", "data:image/svg+xml,x"])
    assert.ok((await svc.from("sites").update({ cover_url: bad }).eq("id", ids.C)).error, bad);
  assert.ok((await svc.from("phases").update({ icon: "rocket" }).eq("id", ids.phC1)).error);
  const db = await signIn("foreman");
  assert.equal(ok(await db.from("sites").select("cover_url").eq("id", ids.A))[0].cover_url, "/sites/site-a.svg");
  // A foreman is not an owner: the update matches no row and nothing changes.
  const tried = await db.from("sites").update({ cover_url: "/x.svg" }).eq("id", ids.A).select();
  assert.ok(tried.error || tried.data.length === 0, "foremen cannot change covers");
  assert.equal(ok(await db.from("sites").select("cover_url").eq("id", ids.A))[0].cover_url, "/sites/site-a.svg");
  assert.ok((await db.from("phases").update({ icon: "paint" }).eq("id", ids.phA1).select()).error
    || ok(await db.from("phases").update({ icon: "paint" }).eq("id", ids.phA1).select()).length === 0);
  assert.equal(ok(await db.from("phases").select("icon").eq("id", ids.phA1))[0].icon, "foundation");
});

test("no work today needs a reason and only applies before anything is submitted", async () => {
  const head = await signIn("sitehead"), foreman = await signIn("foreman");
  const b = await report(head, ids.B);
  assert.match(await code(head.rpc("mark_no_work", { p_report: b.id, p_reason: " " })), /reason_required/);
  const marked = ok(await head.rpc("mark_no_work", { p_report: b.id, p_reason: "ฝนตกหนัก หยุดงานทั้งไซต์" }));
  assert.equal(marked.status, "no_work");
  assert.ok(await code(head.from("report_entries").insert({ id: randomUUID(), report_id: b.id, site_id: ids.B, phase_id: ids.phB1, description: "x" })));
  const a = await report(foreman);
  const entry = await draft(foreman, a);
  await photo(foreman, entry);
  ok(await foreman.rpc("submit_entry", { p_entry: entry.id }));
  assert.match(await code(foreman.rpc("mark_no_work", { p_report: a.id, p_reason: "ฝนตก" })), /report_has_entries/);
  await resetReports();
});
