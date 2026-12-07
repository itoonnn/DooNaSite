import { test, expect } from "@playwright/test";
import { admin, ok, password, resetReports } from "../scripts/fixtures.mjs";
import { jpeg } from "./exif-jpeg.mjs";

test.setTimeout(120_000);
test.beforeEach(() => resetReports());
test.afterAll(() => resetReports());

test("the time a photo was taken is kept from the camera and shown on the report", async ({ page }) => {
  await page.goto("/auth/login?lang=th");
  await page.locator("[name=email]").fill("phase1-foreman@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  // Taken yesterday 08:15 Bangkok time: the date is shown because it differs from today.
  const y = new Date(Date.now() + 7 * 3600e3 - 24 * 3600e3).toISOString().slice(0, 10).replaceAll("-", ":");
  const photo = Buffer.from(jpeg({ original: `${y} 08:15:00`, offset: "+07:00" }));
  await page.locator("input[type=file]").first().setInputFiles({ name: "cam.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByRole("img", { name: "รูปที่ 1" })).toBeAttached();
  const text = "เวลาถ่ายรูป " + Date.now();
  await page.locator("textarea").first().fill(text);
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });

  const entry = ok(await admin().from("report_entries").select("id,attachments(taken_at)").eq("description", text))[0];
  expect(new Date(entry.attachments[0].taken_at).toISOString()).toBe(new Date(`${y.replaceAll(":", "-")}T08:15:00+07:00`).toISOString());
  await page.getByRole("link", { name: "กลับหน้าวันนี้" }).click();
  await page.locator(".site").filter({ hasText: "Site A" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await expect(page.locator(`#entry-${entry.id} .taken`)).toContainText(/ถ่ายเมื่อ .+ 08:15/);
});
