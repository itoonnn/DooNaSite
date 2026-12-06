import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { client, admin, ok, password, ids } from "../scripts/fixtures.mjs";

test("new confirmed identity has no site, assignment or file grants", async () => {
  const db = client();
  const service = admin();
  const address = "signup-" + randomUUID() + "@example.test";
  let userId;
  try {
    const response = await fetch(
      process.env.NEXT_PUBLIC_SUPABASE_URL + "/auth/v1/settings",
      { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } },
    );
    assert.equal(response.status, 200);
    const settings = await response.json();
    assert.equal(settings.disable_signup, false);
    assert.equal(settings.external.google, true);
    const signup = ok(await service.auth.admin.createUser({
      email: address, password, email_confirm: true,
    }));
    assert.ok(signup.user?.id, "Registration must succeed");
    userId = signup.user.id;
    ok(await service.auth.admin.updateUserById(userId, { email_confirm: true }));
    ok(await db.auth.signInWithPassword({ email: address, password }));
    ok(await db.rpc("accept_invites"));
    for (const table of ["sites", "assignments", "site_members", "org_heads"]) {
      assert.deepEqual(ok(await db.from(table).select("*")), []);
    }
    assert.ok(
      (await db.storage.from("work-files").download(ids.a1 + "/brief.txt")).error,
    );
  } finally {
    await db.auth.signOut();
    if (userId) ok(await service.auth.admin.deleteUser(userId));
  }
});
