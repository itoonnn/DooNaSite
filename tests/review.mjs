import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { admin, ok, ids, signIn, resetReports, bkkToday } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const today = bkkToday();
const err = async (p) => (await p).error?.message ?? null;
const created = [];

before(() => resetReports());
after(async () => {
  const svc = admin();
  ok(await svc.from("phases").delete().like("name", "TEST %"));
  for (const id of created) ok(await svc.from("sites").delete().eq("id", id));
  ok(await svc.from("phases").update({ name: "งานฐานราก", closed_at: null }).eq("id", ids.phA1));
  await resetReports();
});

async function sentEntry(db, text = "ก่ออิฐผนังชั้น 1 ด้านทิศเหนือ") {
  const rep = ok(await db.rpc("ensure_report", { p_site: ids.A, p_date: today }));
  const entry = { id: randomUUID(), report_id: rep.id, site_id: ids.A, phase_id: ids.phA1, description: text };
  ok(await db.from("report_entries").upsert(entry));
  const a = { id: randomUUID(), entry_id: entry.id, site_id: ids.A, mime_type: "image/png", byte_size: png.length };
  ok(await db.from("attachments").insert(a));
  ok(await db.storage.from("report-files").upload(`${ids.A}/${entry.id}/${a.id}`, png, { contentType: "image/png" }));
  ok(await db.rpc("submit_entry", { p_entry: entry.id }));
  return { entry, rep, photo: a };
}

test("only site heads and org heads review, and reasons are required", async () => {
  const [foreman, mixed, sitehead, chief, contractor] = await Promise.all(
    ["foreman", "mixed", "sitehead", "chief", "contractor"].map(signIn));
  const { entry } = await sentEntry(foreman);
  for (const db of [foreman, mixed, sitehead])
    assert.match(await err(db.rpc("review_entry", { p_entry: entry.id, p_action: "approved" })), /entry_not_found/);
  assert.match(await err(chief.rpc("review_entry", { p_entry: entry.id, p_action: "needs_info", p_message: " " })), /message_required/);
  assert.match(await err(chief.rpc("review_entry", { p_entry: entry.id, p_action: "deleted" })), /invalid_action/);
  ok(await chief.rpc("review_entry", { p_entry: entry.id, p_action: "needs_info", p_message: "ขอรูปมุมกว้างเพิ่ม" }));
  // The team answers in the same entry; people outside the site see nothing.
  ok(await foreman.from("entry_comments").insert({ entry_id: entry.id, site_id: ids.A, body: "ส่งเพิ่มพรุ่งนี้เช้า" }));
  assert.ok(await err(foreman.from("entry_comments").insert({ entry_id: entry.id, site_id: ids.A, body: "x", kind: "approved" })));
  const thread = ok(await chief.from("entry_comments").select("kind,body").eq("entry_id", entry.id).order("created_at"));
  assert.deepEqual(thread.map((c) => c.kind), ["needs_info", "comment"]);
  for (const db of [sitehead, contractor]) assert.deepEqual(ok(await db.from("entry_comments").select("id")), []);
  ok(await chief.rpc("review_entry", { p_entry: entry.id, p_action: "approved" }));
  const after = ok(await chief.from("report_entries").select("review_status,status").eq("id", entry.id))[0];
  assert.deepEqual(after, { review_status: "approved", status: "submitted" });
  await resetReports();
});

test("a returned entry keeps the old version, goes back to its author and is resubmitted", async () => {
  const [foreman, chief, mixed] = await Promise.all(["foreman", "chief", "mixed"].map(signIn));
  const { entry, rep, photo } = await sentEntry(foreman, "เทพื้นชั้น 2 จำนวน 8 ลบ.ม.");
  ok(await chief.rpc("review_entry", { p_entry: entry.id, p_action: "returned", p_message: "ปริมาณไม่ตรงใบส่งของ" }));
  // Staff still see it as returned; the author can edit text and photos again.
  assert.equal(ok(await mixed.from("report_entries").select("status").eq("id", entry.id))[0].status, "returned");
  assert.ok(await err(chief.rpc("review_entry", { p_entry: entry.id, p_action: "approved" })), "cannot review a returned entry");
  ok(await foreman.from("report_entries").upsert({ ...entry, description: "เทพื้นชั้น 2 จำนวน 6 ลบ.ม." }));
  ok(await foreman.storage.from("report-files").remove([`${ids.A}/${entry.id}/${photo.id}`]));
  ok(await foreman.from("attachments").delete().eq("id", photo.id));
  assert.match(await err(foreman.rpc("submit_entry", { p_entry: entry.id })), /photo_required/);
  const b = { id: randomUUID(), entry_id: entry.id, site_id: ids.A, mime_type: "image/png", byte_size: png.length };
  ok(await foreman.from("attachments").insert(b));
  ok(await foreman.storage.from("report-files").upload(`${ids.A}/${entry.id}/${b.id}`, png, { contentType: "image/png" }));
  const again = ok(await foreman.rpc("submit_entry", { p_entry: entry.id }));
  assert.equal(again.status, "submitted");
  assert.equal(again.review_status, "pending");
  const revs = ok(await chief.from("report_revisions").select("reason,snapshot").eq("report_id", rep.id).order("revision"));
  assert.deepEqual(revs.map((r) => r.reason), ["submit", "returned", "resubmit"]);
  assert.equal(revs[1].snapshot.entries[0].description, "เทพื้นชั้น 2 จำนวน 8 ลบ.ม.");
  assert.equal(revs[2].snapshot.entries[0].description, "เทพื้นชั้น 2 จำนวน 6 ลบ.ม.");
  const kinds = ok(await chief.from("entry_comments").select("kind").eq("entry_id", entry.id).order("created_at"));
  assert.deepEqual(kinds.map((k) => k.kind), ["returned", "resubmitted"]);
  await resetReports();
});

test("follow-ups have an owner, a date and a status, scoped to the site", async () => {
  const [foreman, chief, mixed, sitehead] = await Promise.all(["foreman", "chief", "mixed", "sitehead"].map(signIn));
  const { entry } = await sentEntry(foreman);
  const f = { id: randomUUID(), site_id: ids.A, entry_id: entry.id, title: "ปูนหมด ต้องการสั่งเพิ่ม 20 ถุง" };
  ok(await foreman.from("followups").upsert(f, { onConflict: "id", ignoreDuplicates: true }));
  ok(await foreman.from("followups").upsert(f, { onConflict: "id", ignoreDuplicates: true }));
  assert.equal(ok(await chief.from("followups").select("id").eq("site_id", ids.A)).length, 1);
  const sh = ok(await sitehead.auth.getUser()).user.id, mx = ok(await mixed.auth.getUser()).user.id;
  const staffA = ok(await chief.rpc("site_staff", { p_site: ids.A })).map((s) => s.role).sort();
  assert.deepEqual(staffA, ["chief", "foreman", "foreman"]);
  assert.deepEqual(ok(await sitehead.rpc("site_staff", { p_site: ids.A })), []);
  assert.match(await err(chief.from("followups").update({ assignee: sh }).eq("id", f.id)), /assignee_not_staff/);
  ok(await chief.from("followups").update({ assignee: mx, due_date: today }).eq("id", f.id));
  ok(await mixed.from("followups").update({ status: "in_progress" }).eq("id", f.id));
  ok(await mixed.from("followups").update({ status: "closed" }).eq("id", f.id));
  const row = ok(await chief.from("followups").select("status,closed_at,assignee").eq("id", f.id))[0];
  assert.equal(row.status, "closed");
  assert.ok(row.closed_at);
  assert.deepEqual(ok(await sitehead.from("followups").select("id")), []);
  assert.ok(await err(foreman.from("followups").insert({ site_id: ids.B, title: "x" })), "not staff of B");
  await resetReports();
});

test("owners manage phases of their own sites; renaming keeps old reports", async () => {
  const [foreman, chief, sitehead] = await Promise.all(["foreman", "chief", "sitehead"].map(signIn));
  ok(await sitehead.from("phases").insert({ site_id: ids.B, name: "TEST หลังคา", position: 9, icon: "roof" }));
  assert.ok(await err(sitehead.from("phases").insert({ site_id: ids.A, name: "TEST x", icon: "roof" })));
  assert.ok(await err(foreman.from("phases").insert({ site_id: ids.A, name: "TEST y", icon: "roof" })));
  const renamed = ok(await foreman.from("phases").update({ name: "เปลี่ยนชื่อ" }).eq("id", ids.phA1).select());
  assert.equal(renamed.length, 0, "foremen cannot rename");
  const { entry } = await sentEntry(foreman);
  ok(await chief.from("phases").update({ name: "งานฐานราก (ใหม่)" }).eq("id", ids.phA1));
  assert.equal(ok(await chief.from("report_entries").select("phase_name").eq("id", entry.id))[0].phase_name, "งานฐานราก");
  ok(await chief.from("phases").update({ name: "งานฐานราก" }).eq("id", ids.phA1));
  await resetReports();
});

test("org heads create sites and manage covers; others cannot", async () => {
  const [foreman, chief, sitehead] = await Promise.all(["foreman", "chief", "sitehead"].map(signIn));
  const site = { id: randomUUID(), name: "TEST ไซต์ใหม่", org_id: ids.org, project_id: ids.projDemo };
  ok(await chief.from("sites").insert(site));
  created.push(site.id);
  assert.equal(ok(await chief.from("sites").select("name").eq("id", site.id))[0].name, "TEST ไซต์ใหม่");
  assert.ok(await err(foreman.from("sites").insert({ name: "TEST x", org_id: ids.org })));
  assert.ok(await err(chief.from("sites").insert({ name: "TEST y", org_id: ids.foreign })));
  assert.ok(await err(chief.from("sites").insert({ name: "TEST z", org_id: ids.org, project_id: ids.projForeign })));
  const path = `${ids.A}/${randomUUID()}.png`;
  ok(await chief.storage.from("site-covers").upload(path, png, { contentType: "image/png" }));
  assert.ok((await foreman.storage.from("site-covers").upload(`${ids.A}/${randomUUID()}.png`, png, { contentType: "image/png" })).error);
  assert.ok((await sitehead.storage.from("site-covers").upload(`${ids.A}/${randomUUID()}.png`, png, { contentType: "image/png" })).error);
  assert.ok(!(await foreman.storage.from("site-covers").download(path)).error, "site staff can see the cover");
  assert.ok((await sitehead.storage.from("site-covers").download(path)).error, "other sites cannot");
  ok(await chief.storage.from("site-covers").remove([path]));
});

test("people see names only of those they work with", async () => {
  const foreman = await signIn("foreman");
  const names = ok(await foreman.from("profiles").select("email")).map((p) => p.email).sort();
  assert.deepEqual(names, [
    "phase1-chief@example.test", "phase1-contractor@example.test",
    "phase1-foreman@example.test", "phase1-mixed@example.test",
  ]);
  const me = ok(await foreman.auth.getUser()).user.id;
  ok(await foreman.from("profiles").update({ display_name: "สมชาย" }).eq("id", me));
  const other = ok(await foreman.from("profiles").update({ display_name: "x" }).neq("id", me).select());
  assert.equal(other.length, 0);
  ok(await admin().from("profiles").update({ display_name: "สมชาย (โฟร์แมน)" }).eq("id", me));
});
