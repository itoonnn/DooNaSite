import { test, expect, type Page } from "@playwright/test";
import { admin, ok, password, resetReports } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function signIn(page: Page) {
  await page.goto("/auth/login?lang=th");
  await page.locator("[name=email]").fill("phase1-foreman@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
}
const submitted = async (text: string) =>
  ok(await admin().from("report_entries").select("status").eq("description", text)).map((r: { status: string }) => r.status);

test.setTimeout(120_000);
test.beforeEach(() => resetReports());
test.afterAll(() => resetReports());

test("an entry confirmed without signal is kept on the device and sent when the connection returns", async ({ page, context }) => {
  await signIn(page);
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "รูปที่ 1" })).toBeVisible();
  const text = "เทพื้นชั้น 1 ออฟไลน์ " + Date.now();
  await page.locator("textarea").first().fill(text);
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await expect(page.getByRole("button", { name: "ส่ง", exact: true })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "บันทึกไว้ในเครื่องแล้ว" })).toBeVisible();
  await expect(page.locator(".net-pill")).toContainText("รอส่ง 1");
  expect(await submitted(text)).toEqual([]);

  await context.setOffline(false);
  await expect.poll(() => submitted(text), { timeout: 30_000 }).toEqual(["submitted"]);
  await expect(page.locator(".net-pill")).toHaveCount(0, { timeout: 10_000 });
});

test("the capture screen reopens offline with the draft still there", async ({ page, context }) => {
  await signIn(page);
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await expect(page).toHaveURL(/\/new\?entry=/);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // A controlled load puts this page in the offline cache.
  await page.reload();
  await page.locator("textarea").first().fill("ร่างก่อนเน็ตหลุด");
  await page.waitForTimeout(800); // autosave runs after 400 ms

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("textarea").first()).toHaveValue("ร่างก่อนเน็ตหลุด");
  await context.setOffline(false);
});

test("another account on the same device does not see or send someone else's local entries", async ({ page }) => {
  await signIn(page);
  await page.goto("/outbox");
  await page.evaluate(async () => {
    const req = indexedDB.open("doonasite", 1);
    await new Promise((r) => { req.onsuccess = r; req.onupgradeneeded = () => req.result.createObjectStore("drafts", { keyPath: "key" }); });
    const tx = req.result.transaction("drafts", "readwrite");
    tx.objectStore("drafts").put({ key: "someone-else:x", entryId: "x", description: "ของคนอื่น", photos: [], stage: "queued", updatedAt: Date.now() });
    await new Promise((r) => { tx.oncomplete = r; });
  });
  await page.reload();
  await expect(page.getByText("ไม่มีรายการค้างในเครื่องนี้")).toBeVisible();
  await expect(page.getByText("ของคนอื่น")).toHaveCount(0);
});

test("access removed while offline: the entry stays on the device with the reason, nothing is sent", async ({ page, context }) => {
  await signIn(page);
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "รูปที่ 1" })).toBeVisible();
  const text = "ถอนสิทธิ์ระหว่างออฟไลน์ " + Date.now();
  await page.locator("textarea").first().fill(text);
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await expect(page.getByRole("button", { name: "ส่ง", exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "บันทึกไว้ในเครื่องแล้ว" })).toBeVisible();

  const users = ok(await admin().auth.admin.listUsers({ perPage: 1000 })).users;
  const foreman = users.find((u: { email?: string }) => u.email === "phase1-foreman@example.test")!.id;
  const siteA = "10000000-0000-4000-8000-000000000003";
  ok(await admin().from("site_members").delete().eq("user_id", foreman).eq("site_id", siteA));
  try {
    await context.setOffline(false);
    await page.getByRole("link", { name: "รายการในเครื่อง" }).click();
    await page.getByRole("button", { name: "ลองส่งอีกครั้ง" }).click();
    await expect(page.getByText("ส่งไม่สำเร็จ")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(text)).toBeVisible();
    expect(await submitted(text)).toEqual([]);
  } finally {
    ok(await admin().from("site_members").upsert({ user_id: foreman, site_id: siteA, role: "foreman" }));
  }
});
