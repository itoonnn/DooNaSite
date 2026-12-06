import { test } from "node:test";
import assert from "node:assert/strict";
import { admin, ok, ids, signIn } from "../scripts/fixtures.mjs";
const matrix = {
  foreman: ["a1", "a2"],
  sitehead: ["b1"],
  chief: ["a1", "a2", "b1"],
  contractor: ["a1"],
  waiting: [],
  mixed: ["a1", "a2", "b1"],
};
// Only site heads (own site) and org heads (own org) may rename work.
const canRename = {
  foreman: [],
  sitehead: ["b1"],
  chief: ["a1", "a2", "b1"],
  contractor: [],
  waiting: [],
  mixed: ["b1"],
};
// Writes the current title back, so a permitted update changes nothing.
async function renamable(db) {
  const names = [];
  for (const name of ["a1", "a2", "b1", "c1"]) {
    const rows = ok(
      await db
        .from("assignments")
        .update({ title: name })
        .eq("id", ids[name])
        .select("id"),
    );
    if (rows.length) names.push(name);
  }
  return names;
}
async function visible(db) {
  return ok(await db.from("assignments").select("title").order("title")).map(
    (a) => a.title,
  );
}
async function readable(db) {
  const names = [];
  for (const name of ["a1", "a2", "b1", "c1"])
    if (!(await db.storage.from("work-files").download(ids[name] + "/brief.txt")).error)
      names.push(name);
  return names;
}
for (const [role, allowed] of Object.entries(matrix))
  test(role + " sees only assigned work and files", async () => {
    const db = await signIn(role);
    try {
      ok(await db.auth.refreshSession());
      assert.deepEqual(
        ok(await db.from("assignments").select("title").order("title")).map(
          (a) => a.title,
        ),
        allowed,
      );
      for (const name of ["a1", "a2", "b1", "c1"]) {
        const file = await db.storage
          .from("work-files")
          .download(ids[name] + "/brief.txt");
        if (allowed.includes(name))
          assert.equal(await ok(file).text(), "Private " + name);
        else assert.ok(file.error);
      }
      assert.deepEqual(await renamable(db), canRename[role]);
    } finally {
      ok(await db.auth.signOut());
    }
  });
test("revoking a contractor removes work and file from the current session", async () => {
  const db = await signIn("contractor"),
    svc = admin(),
    who = ok(await db.auth.getUser()).user.id;
  try {
    ok(
      await svc
        .from("assignments")
        .update({ contractor_id: null })
        .eq("id", ids.a1),
    );
    assert.deepEqual(ok(await db.from("assignments").select("id")), []);
    assert.ok(
      (await db.storage.from("work-files").download(ids.a1 + "/brief.txt"))
        .error,
    );
  } finally {
    ok(
      await svc
        .from("assignments")
        .update({ contractor_id: who })
        .eq("id", ids.a1),
    );
    ok(await db.auth.signOut());
  }
});
// Removing a membership or org head row must close data, files and rename
// rights in the session that is already open. Mixed keeps its other site.
const revocations = [
  ["foreman", "site_members", { site_id: ids.A }, ["a1", "a2"], []],
  ["sitehead", "site_members", { site_id: ids.B }, ["b1"], []],
  ["chief", "org_heads", { org_id: ids.org }, ["a1", "a2", "b1"], []],
  ["mixed", "site_members", { site_id: ids.B }, ["a1", "a2", "b1"], ["a1", "a2"]],
];
for (const [role, table, scope, before, after] of revocations)
  test("revoking " + role + " " + table + " closes work, files and rename in the current session", async () => {
    const db = await signIn(role),
      svc = admin(),
      who = ok(await db.auth.getUser()).user.id,
      match = { user_id: who, ...scope },
      rows = ok(await svc.from(table).select("*").match(match));
    assert.equal(rows.length, 1);
    try {
      assert.deepEqual(await visible(db), before);
      assert.deepEqual(await readable(db), before);
      ok(await svc.from(table).delete().match(match));
      assert.deepEqual(await visible(db), after);
      assert.deepEqual(await readable(db), after);
      assert.deepEqual(await renamable(db), []);
    } finally {
      ok(await svc.from(table).upsert(rows));
      ok(await db.auth.signOut());
    }
  });
