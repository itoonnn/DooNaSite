import { admin, ok, email, ids, roles, password, resetReports } from "./fixtures.mjs";
const db = admin(),
  users = {};
const existing = ok(await db.auth.admin.listUsers({ perPage: 1000 })).users;
for (const role of roles) {
  const old = existing.find((u) => u.email === email(role));
  users[role] = old
    ? ok(await db.auth.admin.updateUserById(old.id, { password })).user.id
    : ok(
        await db.auth.admin.createUser({
          email: email(role),
          password,
          email_confirm: true,
        }),
      ).user.id;
}
const names = {
  foreman: "สมชาย (โฟร์แมน)",
  sitehead: "วิชัย (หัวหน้าไซต์)",
  chief: "เจ้าของ (หัวหน้าทั้งหมด)",
  contractor: "ช่างเอก (ผู้รับเหมา)",
  waiting: "ผู้รอรับสิทธิ์",
  mixed: "มานพ (โฟร์แมน/หัวหน้าไซต์)",
};
ok(
  await db.from("profiles").upsert(
    roles.map((r) => ({ id: users[r], email: email(r), display_name: names[r] })),
  ),
);
ok(
  await db.from("organizations").upsert([
    { id: ids.org, name: "Demo" },
    { id: ids.foreign, name: "Separate organization" },
  ]),
);
ok(
  await db.from("projects").upsert([
    { id: ids.projDemo, org_id: ids.org, name: "โครงการทดลอง" },
    { id: ids.projForeign, org_id: ids.foreign, name: "Separate project" },
  ]),
);
ok(
  await db
    .from("sites")
    .upsert(
      ["A", "B", "C"].map((name) => ({
        id: ids[name],
        name: "Site " + name,
        org_id: name === "C" ? ids.foreign : ids.org,
        project_id: name === "C" ? ids.projForeign : ids.projDemo,
        cover_url: "/sites/site-" + name.toLowerCase() + ".svg",
      })),
    ),
);
ok(
  await db.from("phases").upsert(
    [
      ["phA1", "A", "งานฐานราก", 1, null, "foundation"],
      ["phA2", "A", "งานโครงสร้าง", 2, null, "structure"],
      ["phA3", "A", "งานผนัง", 3, null, "wall"],
      ["phAClosed", "A", "งานรื้อถอน", 0, "2026-01-01T00:00:00Z", "demolish"],
      ["phB1", "B", "งานระบบไฟฟ้า", 1, null, "electrical"],
      ["phB2", "B", "งานประปา", 2, null, "plumbing"],
      ["phC1", "C", "Foundation", 1, null, "foundation"],
    ].map(([id, site, name, position, closed_at, icon]) => ({
      id: ids[id],
      site_id: ids[site],
      name,
      position,
      closed_at,
      icon,
    })),
  ),
);
// Staging keeps reports people have entered; local runs start clean.
if (!process.env.SEED_KEEP_REPORTS) await resetReports(db);
ok(
  await db.from("org_heads").upsert({ user_id: users.chief, org_id: ids.org }),
);
ok(
  await db.from("site_members").upsert(
    [
      ["foreman", "A", "foreman"],
      ["sitehead", "B", "site_head"],
      ["mixed", "A", "foreman"],
      ["mixed", "B", "site_head"],
    ].map(([u, s, role]) => ({ user_id: users[u], site_id: ids[s], role })),
  ),
);
for (const [task, site] of [
  ["a1", "A"],
  ["a2", "A"],
  ["b1", "B"],
  ["c1", "C"],
]) {
  ok(
    await db
      .from("assignments")
      .upsert({
        id: ids[task],
        title: task,
        site_id: ids[site],
        contractor_id: task === "a1" ? users.contractor : null,
      }),
  );
  ok(
    await db.storage
      .from("work-files")
      .upload(
        ids[task] + "/brief.txt",
        new Blob(["Private " + task], { type: "text/plain" }),
        { upsert: true, cacheControl: "0" },
      ),
  );
}
console.log(
  "Seeded six accounts, three sites in two organizations and four private files",
);
