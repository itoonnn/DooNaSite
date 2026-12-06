import { test, expect, type Page } from "@playwright/test";
import { resetReports, password } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function login(page: Page, role: string) {
  await page.goto("/auth/login");
  await page.locator("[name=email]").fill("phase1-" + role + "@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
}

// Local storage may cold-start inside the hook, which counts toward the test.
test.setTimeout(90_000);
test.beforeEach(() => resetReports());
test.afterAll(() => resetReports());

test("foreman records work with a photo and the chief opens it", async ({ page, browser }) => {
  await login(page, "foreman");
  await expect(page.getByText("Site A")).toBeVisible();
  // Every site card leads with a picture.
  await expect(page.locator(".site").filter({ hasText: "Site A" }).locator("img.cover-img"))
    .toHaveAttribute("src", "/sites/site-a.svg");
  // Site → photo → speak/type → check → send.
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await expect(page.getByRole("heading", { name: "บันทึกงาน" })).toBeVisible();

  // Checking without a photo is stopped on the device.
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await expect(page.getByRole("status")).toContainText("เพิ่มรูปอย่างน้อย 1 รูป");

  await page.locator("input[type=file]").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("img", { name: "รูปที่ 1" })).toBeVisible();
  await page.getByPlaceholder("ทำอะไร ที่ไหน ปริมาณเท่าไร").fill("เทคอนกรีตฐานราก F1 จำนวน 3 ลบ.ม.");
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
  await expect(page.getByRole("button", { name: "เปลี่ยน Phase" })).toBeVisible();

  // The draft survives a reload on the same device.
  // Wait until the draft is really stored on this device, not for a fixed time.
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open("doonasite");
    open.onsuccess = () => {
      const all = open.result.transaction("drafts").objectStore("drafts").getAll();
      all.onsuccess = () => resolve(all.result.filter((d) => d.description && d.photos.length && d.phaseId).length);
    };
    open.onerror = () => resolve(0);
  }))).toBe(1);
  await page.reload();
  await expect(page.getByPlaceholder("ทำอะไร ที่ไหน ปริมาณเท่าไร")).toHaveValue("เทคอนกรีตฐานราก F1 จำนวน 3 ลบ.ม.");
  await expect(page.getByRole("img", { name: "รูปที่ 1" })).toBeVisible();

  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await expect(page.getByRole("heading", { name: "ตรวจรายการก่อนส่ง" })).toBeVisible();
  await expect(page.getByText("งานฐานราก")).toBeVisible();
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });

  // The next entry starts with the phase used last on this site.
  await page.getByRole("link", { name: "บันทึกงานเพิ่ม" }).click();
  await expect(page.getByRole("button", { name: "เปลี่ยน Phase" })).toBeVisible();
  await expect(page.getByText("งานฐานราก")).toBeVisible();

  await page.goto(new URL(page.url()).pathname.replace(/\/new$/, ""));
  await expect(page.getByText("ส่งแล้ว").first()).toBeVisible();
  await expect(page.getByText("เทคอนกรีตฐานราก F1 จำนวน 3 ลบ.ม.")).toBeVisible();
  const photo = page.locator(".entry-photos img").first();
  await expect(photo).toBeVisible();
  const src = await photo.getAttribute("src");
  const media = await page.request.get(src!);
  expect(media.status()).toBe(200);
  expect(media.headers()["cache-control"]).toContain("no-store");

  // Today's card shows the photo that was just sent.
  const reportUrl = new URL(page.url()).pathname;
  await page.goto("/workspace");
  await expect(page.locator(".site").filter({ hasText: "Site A" }).locator(".strip img")).toHaveCount(1);

  const chief = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await login(chief, "chief");
  const siteA = chief.locator(".site").filter({ hasText: "Site A" });
  await expect(siteA.getByText("ส่งแล้ว", { exact: true })).toBeVisible();
  await siteA.getByRole("link", { name: "ดูรายงาน" }).click();
  await expect(chief.getByText("เทคอนกรีตฐานราก F1 จำนวน 3 ลบ.ม.")).toBeVisible();
  expect((await chief.request.get(src!)).status()).toBe(200);

  // A site head of another site cannot open the photo or the report page.
  const other = await (await browser.newContext()).newPage();
  await login(other, "sitehead");
  expect((await other.request.get(src!)).status()).toBe(404);
  const res = await other.goto(reportUrl);
  expect(res?.status()).toBe(404);
});

test("site head marks a day with no work", async ({ page }) => {
  await login(page, "sitehead");
  await page.locator(".site").filter({ hasText: "Site B" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await page.getByText("ไม่มีงานวันนี้").first().click();
  await page.getByPlaceholder("เช่น ฝนตกหนัก หยุดงานทั้งไซต์").fill("ฝนตกหนัก หยุดงานทั้งไซต์");
  await page.getByRole("button", { name: "บันทึกว่าไม่มีงาน" }).click();
  await expect(page.getByText("ฝนตกหนัก หยุดงานทั้งไซต์")).toBeVisible();
  await expect(page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" })).toHaveCount(0);
});
