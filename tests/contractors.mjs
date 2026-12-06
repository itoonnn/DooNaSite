import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { admin, client, ok, ids, signIn, password, resetReports, bkkToday } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const err = async (p) => (await p).error?.message ?? null;
const cleanup = { users: [], projects: [], updates: [] };

after(async () => {
  const db = admin();
  if (cleanup.updates.length) await db.from("task_updates").delete().in("id", cleanup.updates);
  await db.from("task_updates").delete().eq("assignment_id", ids.a1);
  ok(await db.from("assignments").update({ closed_at: null, contractor_id: null }).eq("id", ids.a1).select());
  const users = ok(await db.auth.admin.listUsers({ perPage: 1000 })).users;
  const contractor = users.find((u) => u.email === "phase1-contractor@example.test");
  ok(await db.from("assignments").update({ contractor_id: contractor.id }).eq("id", ids.a1));
  for (const id of cleanup.users) await db.auth.admin.deleteUser(id);
  if (cleanup.projects.length) await db.from("projects").delete().in("id", cleanup.projects);
  await resetReports();
});

async function update(db, task = ids.a1, body = "เดินท่อชั้น 1 เสร็จ") {
  const u = { id: randomUUID(), assignment_id: task, body };
  ok(await db.from("task_updates").insert(u));
  cleanup.updates.push(u.id);
  const f = { id: randomUUID(), update_id: u.id, assignment_id: task, mime_type: "image/png", byte_size: png.length };
  ok(await db.from("task_files").insert(f));
  ok(await db.storage.from("task-files").upload(`${task}/${u.id}/${f.id}`, png, { contentType: "image/png" }));
  return { update: u, file: f };
}

test("a contractor sends updates only on their own open task; staff see them, others do not", async () => {
  const [contractor, foreman, sitehead] = await Promise.all([signIn("contractor"), signIn("foreman"), signIn("sitehead")]);
  // A draft without a photo cannot be sent.
  const bare = { id: randomUUID(), assignment_id: ids.a1, body: "x" };
  ok(await contractor.from("task_updates").insert(bare));
  cleanup.updates.push(bare.id);
  assert.match(await err(contractor.rpc("send_task_update", { p_update: bare.id })), /photo_required/);
  // Not on someone else's task, and status/site cannot be forged.
  assert.ok(await err(contractor.from("task_updates").insert({ id: randomUUID(), assignment_id: ids.a2, body: "x" })));
  assert.ok(await err(foreman.from("task_updates").insert({ id: randomUUID(), assignment_id: ids.a1, body: "x" })));

  const { update: u, file } = await update(contractor);
  ok(await contractor.rpc("send_task_update", { p_update: u.id }));
  const seen = ok(await foreman.from("task_updates").select("id,status,site_id").eq("id", u.id));
  assert.deepEqual(seen, [{ id: u.id, status: "pending", site_id: ids.A }]);
  assert.ok((await foreman.storage.from("task-files").download(`${ids.a1}/${u.id}/${file.id}`)).data);
  // Site B's head does not see site A's contractor work.
  assert.deepEqual(ok(await sitehead.from("task_updates").select("id").eq("id", u.id)), []);
  assert.equal((await sitehead.storage.from("task-files").download(`${ids.a1}/${u.id}/${file.id}`)).data, null);
  // Once sent, the contractor cannot rewrite it.
  assert.deepEqual(ok(await contractor.from("task_updates").update({ body: "changed" }).eq("id", u.id).select()), []);
});

test("staff return an update with a reason, or accept it into today's report as a submitted entry", async () => {
  const [contractor, foreman] = await Promise.all([signIn("contractor"), signIn("foreman")]);
  const { update: u } = await update(contractor);
  ok(await contractor.rpc("send_task_update", { p_update: u.id }));
  assert.match(await err(foreman.rpc("review_task_update", { p_update: u.id, p_action: "returned", p_note: " " })), /note_required/);
  ok(await foreman.rpc("review_task_update", { p_update: u.id, p_action: "returned", p_note: "ขอรูปใกล้ๆ" }));
  // The contractor fixes the text and sends again.
  ok(await contractor.from("task_updates").update({ body: "เดินท่อชั้น 1 เสร็จ ทดสอบแรงดันแล้ว" }).eq("id", u.id));
  ok(await contractor.rpc("send_task_update", { p_update: u.id }));

  // Accepting needs a real submitted entry on the same site.
  assert.match(await err(foreman.rpc("review_task_update", { p_update: u.id, p_action: "accepted", p_entry: randomUUID() })), /entry_required/);
  const report = ok(await foreman.rpc("ensure_report", { p_site: ids.A, p_date: bkkToday() }));
  const entry = randomUUID();
  ok(await foreman.from("report_entries").insert({ id: entry, report_id: report.id, site_id: ids.A, phase_id: ids.phA1, description: "เดินท่อชั้น 1 (ผู้รับเหมา)" }));
  const files = ok(await foreman.from("task_files").select("storage_path,mime_type,byte_size").eq("update_id", u.id));
  for (const f of files) {
    const id = randomUUID();
    ok(await foreman.from("attachments").insert({ id, entry_id: entry, site_id: ids.A, mime_type: f.mime_type, byte_size: f.byte_size }));
    ok(await foreman.storage.from("task-files").copy(f.storage_path, `${ids.A}/${entry}/${id}`, { destinationBucket: "report-files" }));
  }
  ok(await foreman.rpc("submit_entry", { p_entry: entry }));
  ok(await foreman.rpc("review_task_update", { p_update: u.id, p_action: "accepted", p_entry: entry }));
  const done = ok(await contractor.from("task_updates").select("status,entry_id").eq("id", u.id))[0];
  assert.deepEqual(done, { status: "accepted", entry_id: entry });
  assert.match(await err(foreman.rpc("review_task_update", { p_update: u.id, p_action: "returned", p_note: "x" })), /not_pending/);
});

test("closing a task ends the contractor's access; reopening restores it", async () => {
  const [contractor, sitehead, chief] = await Promise.all([signIn("contractor"), signIn("sitehead"), signIn("chief")]);
  assert.equal(ok(await contractor.from("assignments").select("id").eq("id", ids.a1)).length, 1);
  // A site head of another site cannot close it.
  assert.deepEqual(ok(await sitehead.from("assignments").update({ closed_at: new Date().toISOString() }).eq("id", ids.a1).select()), []);
  ok(await chief.from("assignments").update({ closed_at: new Date().toISOString() }).eq("id", ids.a1));
  assert.deepEqual(ok(await contractor.from("assignments").select("id")), []);
  assert.deepEqual(ok(await contractor.from("sites").select("id")), []);
  assert.ok(await err(contractor.from("task_updates").insert({ id: randomUUID(), assignment_id: ids.a1, body: "x" })));
  ok(await chief.from("assignments").update({ closed_at: null }).eq("id", ids.a1));
  assert.equal(ok(await contractor.from("assignments").select("id").eq("id", ids.a1)).length, 1);
});

test("chiefs invite and remove other chiefs, never themselves; chiefs manage projects", async () => {
  const [chief, sitehead] = await Promise.all([signIn("chief"), signIn("sitehead")]);
  const email = "invitee-chief-" + randomUUID().slice(0, 6) + "@example.test";
  assert.match(await err(sitehead.rpc("invite_chief", { p_org: ids.org, p_email: email })), /not_allowed/);
  assert.match(await err(chief.rpc("invite_chief", { p_org: ids.foreign, p_email: email })), /not_allowed/);
  const token = ok(await chief.rpc("invite_chief", { p_org: ids.org, p_email: email }));
  assert.equal(ok(await admin().rpc("invite_by_token", { p_token: token }))[0].role, "chief");
  const listed = ok(await chief.rpc("site_team", { p_site: ids.A })).find((r) => r.email === email);
  assert.equal(listed.role, "chief");

  const user = ok(await admin().auth.admin.createUser({ email, password, email_confirm: true })).user;
  cleanup.users.push(user.id);
  const newChief = client();
  ok(await newChief.auth.signInWithPassword({ email, password }));
  ok(await newChief.rpc("accept_invites"));
  assert.ok(ok(await newChief.from("sites").select("id")).length >= 2);
  const me = ok(await chief.auth.getUser()).user.id;
  assert.match(await err(newChief.rpc("remove_chief", { p_org: ids.org, p_user: user.id })), /not_self/);
  ok(await newChief.rpc("remove_chief", { p_org: ids.org, p_user: me }).then(async (r) => {
    // Put the fixture chief back right away.
    await admin().from("org_heads").upsert({ user_id: me, org_id: ids.org });
    return r;
  }));
  ok(await chief.rpc("remove_chief", { p_org: ids.org, p_user: user.id }));
  assert.deepEqual(ok(await newChief.from("sites").select("id")), []);

  const project = randomUUID();
  assert.ok(await err(sitehead.from("projects").insert({ id: project, org_id: ids.org, name: "x" })));
  ok(await chief.from("projects").insert({ id: project, org_id: ids.org, name: "โครงการทดสอบ" }));
  cleanup.projects.push(project);
  ok(await chief.from("projects").update({ name: "โครงการทดสอบ 2" }).eq("id", project));
  assert.ok(await err(chief.from("projects").insert({ id: randomUUID(), org_id: ids.foreign, name: "x" })));
});
