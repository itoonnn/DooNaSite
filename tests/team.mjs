import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { admin, client, ok, ids, signIn, password } from "../scripts/fixtures.mjs";

const err = async (p) => (await p).error?.message ?? null;
const created = { users: [], tasks: [] };
const newEmail = () => "invitee-" + randomUUID().slice(0, 8) + "@example.test";

async function account(email) {
  const user = ok(await admin().auth.admin.createUser({ email, password, email_confirm: true })).user;
  created.users.push(user.id);
  const db = client();
  ok(await db.auth.signInWithPassword({ email, password }));
  return { db, id: user.id };
}
async function openInvites(chief, site) {
  return ok(await chief.rpc("site_team", { p_site: site })).filter((r) => r.kind === "invite");
}

after(async () => {
  const db = admin();
  for (const id of created.users) await db.auth.admin.deleteUser(id);
  if (created.tasks.length) await db.from("assignments").delete().in("id", created.tasks);
  const chief = await signIn("chief");
  for (const site of [ids.A, ids.B]) for (const i of await openInvites(chief, site)) {
    if (i.email.startsWith("invitee-")) ok(await chief.rpc("cancel_invite", { p_invite: i.id }));
  }
});

test("only the right managers can invite, and only to their own sites", async () => {
  const [chief, sitehead, foreman] = await Promise.all([signIn("chief"), signIn("sitehead"), signIn("foreman")]);
  const email = newEmail();
  const token = ok(await chief.rpc("invite_member", { p_site: ids.A, p_email: " " + email.toUpperCase(), p_role: "foreman", p_lang: "km" }));
  assert.match(token, /^[0-9a-f]{48}$/);
  const invite = (await openInvites(chief, ids.A)).find((i) => i.email === email);
  assert.equal(invite.role, "foreman");
  assert.equal(invite.lang, "km");

  assert.match(await err(foreman.rpc("invite_member", { p_site: ids.A, p_email: newEmail(), p_role: "foreman" })), /not_allowed/);
  // A site head invites contractors to tasks on their site, not members.
  assert.match(await err(sitehead.rpc("invite_member", { p_site: ids.B, p_email: newEmail(), p_role: "foreman" })), /not_allowed/);
  ok(await sitehead.rpc("invite_member", { p_site: ids.B, p_email: newEmail(), p_role: "contractor", p_assignment: ids.b1 }));
  assert.match(await err(sitehead.rpc("invite_member", { p_site: ids.A, p_email: newEmail(), p_role: "contractor", p_assignment: ids.a2 })), /not_allowed/);
  // A task from another site cannot be smuggled in.
  assert.match(await err(sitehead.rpc("invite_member", { p_site: ids.B, p_email: newEmail(), p_role: "contractor", p_assignment: ids.a2 })), /not_allowed/);
  assert.match(await err(chief.rpc("invite_member", { p_site: ids.C, p_email: newEmail(), p_role: "foreman" })), /not_allowed/);
  assert.match(await err(chief.rpc("invite_member", { p_site: ids.A, p_email: "not-an-email", p_role: "foreman" })), /invalid_email/);
  assert.match(await err(chief.rpc("invite_member", { p_site: ids.A, p_email: newEmail(), p_role: "contractor", p_assignment: ids.a1 })), /task_taken/);
  ok(await chief.rpc("site_team", { p_site: ids.A }));
  assert.match(await err(foreman.rpc("site_team", { p_site: ids.A })), /not_allowed/);
});

test("the link token is readable only by the server, and a new link replaces the old one", async () => {
  const chief = await signIn("chief");
  const email = newEmail();
  const first = ok(await chief.rpc("invite_member", { p_site: ids.A, p_email: email, p_role: "foreman" }));
  assert.ok(await err(client().rpc("invite_by_token", { p_token: first })));
  assert.ok(await err(chief.rpc("invite_by_token", { p_token: first })));
  const [row] = ok(await admin().rpc("invite_by_token", { p_token: first }));
  assert.deepEqual({ email: row.email, site: row.site_name, role: row.role, expired: row.expired }, { email, site: "Site A", role: "foreman", expired: false });
  const second = ok(await chief.rpc("invite_member", { p_site: ids.A, p_email: email, p_role: "site_head" }));
  assert.deepEqual(ok(await admin().rpc("invite_by_token", { p_token: first })), []);
  assert.equal(ok(await admin().rpc("invite_by_token", { p_token: second }))[0].role, "site_head");
  assert.equal((await openInvites(chief, ids.A)).filter((i) => i.email === email).length, 1);
});

test("an invited person gets the site or the task on first sign-in, and loses it when removed", async () => {
  const [chief, sitehead] = await Promise.all([signIn("chief"), signIn("sitehead")]);
  const email = newEmail();
  ok(await chief.rpc("invite_member", { p_site: ids.A, p_email: email, p_role: "foreman" }));
  const task = randomUUID();
  ok(await sitehead.from("assignments").insert({ id: task, site_id: ids.B, title: "เดินท่อชั้น 1" }));
  created.tasks.push(task);
  ok(await sitehead.rpc("invite_member", { p_site: ids.B, p_email: email, p_role: "contractor", p_assignment: task }));

  const me = await account(email);
  ok(await me.db.rpc("accept_invites"));
  assert.deepEqual(ok(await me.db.from("site_members").select("site_id,role")), [{ site_id: ids.A, role: "foreman" }]);
  assert.deepEqual(ok(await me.db.from("assignments").select("id").eq("contractor_id", me.id)).map((a) => a.id), [task]);
  assert.equal((await openInvites(chief, ids.A)).some((i) => i.email === email), false);

  // Roles are the chief's call; a site head cannot change them.
  assert.match(await err(sitehead.rpc("set_member_role", { p_site: ids.A, p_user: me.id, p_role: "site_head" })), /not_allowed/);
  ok(await chief.rpc("set_member_role", { p_site: ids.A, p_user: me.id, p_role: "site_head" }));
  assert.equal(ok(await me.db.from("site_members").select("role"))[0].role, "site_head");

  ok(await sitehead.rpc("remove_contractor", { p_assignment: task }));
  assert.deepEqual(ok(await me.db.from("assignments").select("id").eq("contractor_id", me.id)), []);
  ok(await chief.rpc("remove_member", { p_site: ids.A, p_user: me.id }));
  assert.deepEqual(ok(await me.db.from("sites").select("id")), []);
  assert.match(await err(chief.rpc("remove_member", { p_site: ids.A, p_user: me.id })), /not_found/);
});

test("cancelling and task management follow the same rules", async () => {
  const [chief, sitehead] = await Promise.all([signIn("chief"), signIn("sitehead")]);
  ok(await chief.rpc("invite_member", { p_site: ids.B, p_email: newEmail(), p_role: "foreman" }));
  ok(await sitehead.rpc("invite_member", { p_site: ids.B, p_email: newEmail(), p_role: "contractor", p_assignment: ids.b1 }));
  const open = await openInvites(sitehead, ids.B);
  const member = open.find((i) => i.role === "foreman" && i.email.startsWith("invitee-"));
  const contractor = open.find((i) => i.role === "contractor" && i.email.startsWith("invitee-"));
  assert.match(await err(sitehead.rpc("cancel_invite", { p_invite: member.id })), /not_allowed/);
  ok(await sitehead.rpc("cancel_invite", { p_invite: contractor.id }));
  ok(await chief.rpc("cancel_invite", { p_invite: member.id }));

  assert.ok(await err(sitehead.from("assignments").insert({ id: randomUUID(), site_id: ids.A, title: "x" })));
  const foreman = await signIn("foreman");
  assert.ok(await err(foreman.from("assignments").insert({ id: randomUUID(), site_id: ids.A, title: "x" })));
  assert.ok(await err(sitehead.from("assignments").insert({ id: randomUUID(), site_id: ids.B, title: "" })));
  assert.match(await err(sitehead.rpc("remove_contractor", { p_assignment: ids.a1 })), /not_allowed/);
});
