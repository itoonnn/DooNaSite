import { test, expect, type Browser, type Page } from "@playwright/test";
import { admin, ok, password, resetReports } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function as(browser: Browser, role: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto("/auth/login");
  await page.locator("[name=email]").fill("phase1-" + role + "@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  return page;
}

test.setTimeout(120_000);
test.beforeEach(() => resetReports());
test.afterAll(async () => {
  await resetReports();
  ok(await admin().from("phases").delete().eq("name", "งานหลังคา"));
});

test("review loop: help request, return, fix, resubmit and history", async ({ browser }) => {
  // Foreman sends work and asks the office for help in the same step.
  const foreman = await as(browser, "foreman");
  await foreman.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await foreman.locator("input[type=file]").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await foreman.getByPlaceholder("ทำอะไร ที่ไหน ปริมาณเท่าไร").fill("เทพื้นชั้น 2 จำนวน 8 ลบ.ม.");
  await foreman.getByRole("radio", { name: "งานฐานราก" }).click();
  await foreman.getByText("ต้องให้ออฟฟิศช่วย").click();
  await foreman.getByPlaceholder("เช่น ปูนหมด ต้องสั่งเพิ่ม 20 ถุง").fill("ปูนหมด ต้องสั่งเพิ่ม 20 ถุง");
  await foreman.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await foreman.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(foreman.getByText("แจ้งออฟฟิศแล้ว")).toBeVisible({ timeout: 20_000 });

  // Chief sees it on the dashboard and returns it with a reason.
  const chief = await as(browser, "chief");
  await expect(chief.getByText("รอตรวจ 1").first()).toBeVisible();
  await expect(chief.getByText("เรื่องค้าง 1").first()).toBeVisible();
  await chief.locator(".site").filter({ hasText: "Site A" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await expect(chief.getByText("สมชาย (โฟร์แมน)")).toBeVisible();
  await chief.getByPlaceholder("บอกสิ่งที่ต้องเพิ่มหรือแก้").fill("ปริมาณไม่ตรงใบส่งของ");
  await chief.getByRole("button", { name: "ส่งกลับแก้" }).click();
  await expect(chief.locator(".entry .status").filter({ hasText: "ส่งกลับแก้" })).toBeVisible();
  await expect(chief.getByText("ปริมาณไม่ตรงใบส่งของ")).toBeVisible();

  // Chief assigns the follow-up to someone on the site.
  await chief.goto("/inbox");
  const card = chief.locator(".followup").filter({ hasText: "ปูนหมด" });
  await card.locator("select[name=status]").selectOption("in_progress");
  await card.locator("select[name=assignee]").selectOption({ label: "มานพ (โฟร์แมน/หัวหน้าไซต์)" });
  await card.getByRole("button", { name: "บันทึก" }).click();
  await expect(chief.locator(".followup").filter({ hasText: "ปูนหมด" }).getByText("กำลังดำเนินการ").first()).toBeVisible();
  await expect(chief.locator(".followup").filter({ hasText: "ปูนหมด" }).getByText("มานพ (โฟร์แมน/หัวหน้าไซต์)").first()).toBeVisible();

  // Foreman finds it under "to fix", sees the reason, edits and resends.
  await foreman.goto("/inbox");
  await foreman.locator(".link-row").filter({ hasText: "เทพื้นชั้น 2" }).click();
  await foreman.getByRole("link", { name: "แก้ไขแล้วส่งใหม่" }).click();
  await expect(foreman.getByText("ปริมาณไม่ตรงใบส่งของ")).toBeVisible();
  await foreman.getByPlaceholder("ทำอะไร ที่ไหน ปริมาณเท่าไร").fill("เทพื้นชั้น 2 จำนวน 6 ลบ.ม.");
  await foreman.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await foreman.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(foreman.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });

  // Chief sees the new version waiting again, and the old one in history.
  await chief.goto("/inbox");
  await chief.locator(".link-row").filter({ hasText: "เทพื้นชั้น 2 จำนวน 6" }).click();
  await expect(chief.locator(".entry .status").filter({ hasText: "รอตรวจ" })).toBeVisible();
  await chief.getByRole("link", { name: "ประวัติการแก้ไข" }).click();
  await expect(chief.locator(".link-row")).toHaveCount(3);
  await chief.locator(".link-row").filter({ hasText: "ฉบับก่อนแก้" }).click();
  await expect(chief.getByText("เทพื้นชั้น 2 จำนวน 8 ลบ.ม.")).toBeVisible();
  await chief.goBack();
  await chief.goBack();
  await chief.getByRole("button", { name: "ตรวจแล้ว" }).click();
  await expect(chief.locator(".entry .status").filter({ hasText: "ตรวจแล้ว" })).toBeVisible();
});

test("site heads manage phases of their own site only", async ({ browser }) => {
  const head = await as(browser, "sitehead");
  await head.locator(".site").filter({ hasText: "Site B" }).getByRole("link", { name: "จัดการไซต์" }).click();
  await expect(head.getByRole("heading", { name: "จัดการไซต์" })).toBeVisible();
  await head.locator("form").filter({ has: head.locator("input[value=งานหลังคา]") }).getByRole("button").click();
  await expect(head.locator(".phase-row input[name=name]").last()).toHaveValue("งานหลังคา");
  const res = await head.goto("/sites/10000000-0000-4000-8000-000000000003/settings");
  expect(res?.status()).toBe(404);
  const foreman = await as(browser, "foreman");
  expect((await foreman.goto("/sites/10000000-0000-4000-8000-000000000003/settings"))?.status()).toBe(404);
});
