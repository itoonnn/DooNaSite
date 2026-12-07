import { test, expect, type Browser, type Page } from "@playwright/test";
import { admin, bkkToday, ok, password, resetReports, signIn as apiSignIn } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const siteA = "10000000-0000-4000-8000-000000000003";

// Each context is a separate "device" of the same foreman.
async function device(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto("/auth/login?lang=th");
  await page.locator("[name=email]").fill("phase1-foreman@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  return page;
}

// A submitted entry that the chief returned, so its author can edit it again.
async function returnedEntry(page: Page) {
  await page.goto(`/sites/${siteA}/${bkkToday()}/new`);
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  const text = "ฉบับแรก " + Date.now();
  await page.locator("textarea").first().fill(text);
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
  const id = ok(await admin().from("report_entries").select("id").eq("description", text))[0].id as string;
  const chief = await apiSignIn("chief");
  ok(await chief.rpc("review_entry", { p_entry: id, p_action: "returned", p_message: "แก้ปริมาณ" }));
  return id;
}

async function edit(page: Page, id: string, text: string) {
  await page.goto(`/sites/${siteA}/${bkkToday()}/new?entry=${id}`);
  await expect(page.locator("textarea").first()).not.toHaveValue("");
  await page.locator("textarea").first().fill(text);
  await page.waitForTimeout(600); // autosave
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
}
const description = async (id: string) =>
  ok(await admin().from("report_entries").select("description,status").eq("id", id))[0];

test.setTimeout(120_000);
test.beforeEach(() => resetReports());
test.afterAll(() => resetReports());

test("changed on another device: the author is told and chooses to keep this device's version", async ({ browser }) => {
  const a = await device(browser);
  const id = await returnedEntry(a);
  const b = await device(browser);
  // Both devices open the returned entry; A saves a change to the server first.
  await edit(b, id, "ฉบับจากเครื่อง B");
  const other = await apiSignIn("foreman");
  ok(await other.from("report_entries").update({ description: "ฉบับจากเครื่อง A" }).eq("id", id).select());

  await b.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(b.getByText("รายการนี้ถูกแก้จากเครื่องอื่นหลังจากคุณเปิด")).toBeVisible({ timeout: 20_000 });
  expect(await description(id)).toEqual({ description: "ฉบับจากเครื่อง A", status: "returned" });

  await b.getByRole("button", { name: "ใช้ฉบับในเครื่องนี้" }).click();
  await expect(b.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
  expect(await description(id)).toEqual({ description: "ฉบับจากเครื่อง B", status: "submitted" });
});

test("already sent from another device: nothing is overwritten and this device's copy can be discarded", async ({ browser }) => {
  const a = await device(browser);
  const id = await returnedEntry(a);
  const b = await device(browser);
  await edit(b, id, "ฉบับจากเครื่อง B");
  await edit(a, id, "ฉบับจากเครื่อง A");
  await a.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(a.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });

  await b.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(b.getByText("รายการนี้ถูกส่งจากเครื่องอื่นแล้ว")).toBeVisible({ timeout: 20_000 });
  expect(await description(id)).toEqual({ description: "ฉบับจากเครื่อง A", status: "submitted" });
  await b.getByRole("button", { name: "ทิ้งฉบับในเครื่องนี้" }).click();
  await expect(b).toHaveURL(new RegExp(`/sites/${siteA}/${bkkToday()}$`));
  await b.goto("/outbox");
  await expect(b.getByText("ไม่มีรายการค้างในเครื่องนี้")).toBeVisible();
});

test("a retry of this device's own write is not a conflict", async ({ browser }) => {
  const a = await device(browser);
  const id = await returnedEntry(a);
  await edit(a, id, "แก้แล้วส่งใหม่");
  // The first attempt writes the text, then the final submit is refused once.
  await a.route("**/rest/v1/rpc/submit_entry", (route) =>
    route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ code: "P0001", message: "files_incomplete" }) }),
    { times: 1 });
  await a.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(a.getByText("รูปยังอัปโหลดไม่ครบ")).toBeVisible({ timeout: 20_000 });
  expect(await description(id)).toEqual({ description: "แก้แล้วส่งใหม่", status: "returned" });
  // Edited again on the same device, then sent: still not a conflict.
  await a.getByRole("button", { name: "แก้ไข" }).click();
  await a.locator("textarea").first().fill("แก้แล้วส่งใหม่ รอบสอง");
  await a.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await a.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(a.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
  expect(await description(id)).toEqual({ description: "แก้แล้วส่งใหม่ รอบสอง", status: "submitted" });
});
