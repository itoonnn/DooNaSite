import { test, expect, type Browser, type Page } from "@playwright/test";
import { admin, ok, password, resetReports } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const a1 = "10000000-0000-4000-8000-000000000006";

async function as(browser: Browser, role: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto("/auth/login?lang=th");
  await page.locator("[name=email]").fill("phase1-" + role + "@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  return page;
}

test.setTimeout(120_000);
test.beforeEach(async () => {
  await resetReports();
  ok(await admin().from("task_updates").delete().eq("assignment_id", a1).select());
});
test.afterAll(async () => {
  ok(await admin().from("task_updates").delete().eq("assignment_id", a1).select());
  await resetReports();
});

test("contractor update: send, returned with a note, fixed, accepted into today's report", async ({ browser }) => {
  const contractor = await as(browser, "contractor");
  await contractor.goto("/work/" + a1);
  await contractor.locator("input[type=file]").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await contractor.getByLabel("ทำอะไรไปบ้าง").fill("เดินท่อน้ำชั้น 1 เสร็จ 12 เมตร");
  await contractor.getByRole("button", { name: "ส่งให้ทีมไซต์ตรวจ" }).click();
  await expect(contractor.getByText("รอทีมไซต์ตรวจ")).toBeVisible({ timeout: 20_000 });

  // The foreman sees it from the day page and returns it.
  const foreman = await as(browser, "foreman");
  await foreman.locator(".site").filter({ hasText: "Site A" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await foreman.getByRole("link", { name: /อัปเดตจากผู้รับเหมารอตรวจ 1 รายการ/ }).click();
  await expect(foreman.getByText("เดินท่อน้ำชั้น 1 เสร็จ 12 เมตร")).toBeVisible();
  await foreman.locator("summary", { hasText: "ส่งกลับให้แก้" }).click();
  await foreman.getByPlaceholder("บอกสิ่งที่ต้องแก้หรือถ่ายเพิ่ม").fill("ขอรูปท่อใกล้ๆ");
  await foreman.getByRole("button", { name: "ส่งกลับให้แก้" }).click();
  await expect(foreman.getByText("ไม่มีอัปเดตที่รอตรวจ")).toBeVisible();

  await contractor.reload();
  await expect(contractor.getByText("ขอรูปท่อใกล้ๆ")).toBeVisible();
  await contractor.locator("input[type=file]").setInputFiles({ name: "b.png", mimeType: "image/png", buffer: png });
  await contractor.getByLabel("ทำอะไรไปบ้าง").fill("เดินท่อน้ำชั้น 1 เสร็จ 12 เมตร (เพิ่มรูปใกล้)");
  await contractor.getByRole("button", { name: "ส่งให้ทีมไซต์ตรวจ" }).click();
  await expect(contractor.getByText("รอทีมไซต์ตรวจ")).toBeVisible({ timeout: 20_000 });

  await foreman.reload();
  await foreman.getByLabel("ข้อความที่จะเข้ารายงาน").fill("ผู้รับเหมาเดินท่อน้ำชั้น 1 เสร็จ 12 เมตร");
  await foreman.getByRole("button", { name: "รับเข้ารายงานวันนี้" }).click();
  await expect(foreman.getByText("ไม่มีอัปเดตที่รอตรวจ")).toBeVisible({ timeout: 20_000 });
  await foreman.getByRole("link", { name: "Site A" }).first().click();
  await expect(foreman.getByText("ผู้รับเหมาเดินท่อน้ำชั้น 1 เสร็จ 12 เมตร")).toBeVisible();
  await expect(foreman.locator(".entry-photos img")).toHaveCount(2);

  await contractor.reload();
  await expect(contractor.getByText("รับเข้ารายงานแล้ว")).toBeVisible();
});
