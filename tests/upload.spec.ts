import { test, expect, type Page } from "@playwright/test";
import { admin, ok, resetReports, password } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}.png`, mimeType: "image/png", buffer: png }));
const thumbs = (page: Page) => page.getByRole("img", { name: /^รูปที่ / });

async function openForm(page: Page) {
  await page.goto("/auth/login");
  await page.locator("[name=email]").fill("phase1-foreman@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  await page.getByRole("link", { name: "ถ่ายรูปบันทึกงาน" }).click();
  await expect(page.getByRole("button", { name: "ตรวจก่อนส่ง" })).toBeEnabled({ timeout: 20_000 });
}

async function write(page: Page) {
  await page.getByPlaceholder("ทำอะไร ที่ไหน ปริมาณเท่าไร").fill("ทดสอบอัปโหลดรูป");
  await page.getByRole("radio", { name: "งานฐานราก" }).click();
}

async function send(page: Page) {
  await page.getByRole("button", { name: "ตรวจก่อนส่ง" }).click();
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
}

// Records upload attempts and fails the given one with a server error.
async function failUpload(page: Page, nth: number) {
  const tried: string[] = [];
  await page.context().route("**/storage/v1/object/report-files/**", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    tried.push(route.request().url().split("/").pop()!);
    return tried.length === nth
      ? route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"server error"}' })
      : route.continue();
  });
  return tried;
}

test.setTimeout(90_000);
test.beforeEach(() => resetReports());
test.afterAll(() => resetReports());

test("a retry sends only the photos the server does not have yet", async ({ page }) => {
  await openForm(page);
  await page.locator("input[type=file]").setInputFiles(photos(3));
  await expect(thumbs(page)).toHaveCount(3);
  await write(page);
  const tried = await failUpload(page, 2);
  await send(page);
  await expect(page.getByRole("status")).toContainText("ส่งไม่สำเร็จ", { timeout: 20_000 });
  await page.getByRole("button", { name: "ส่ง", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
  expect(tried).toHaveLength(4); // 1 ok, 2 fails; retry: 2 and 3 only
  expect(tried.filter((id) => id === tried[0])).toHaveLength(1);
});

test("a photo removed after its upload failed does not block sending", async ({ page }) => {
  await openForm(page);
  await page.locator("input[type=file]").setInputFiles(photos(2));
  await expect(thumbs(page)).toHaveCount(2);
  await write(page);
  await failUpload(page, 2);
  await send(page);
  await expect(page.getByRole("status")).toContainText("ส่งไม่สำเร็จ", { timeout: 20_000 });
  await page.getByRole("button", { name: "แก้ไข" }).click();
  await page.getByRole("button", { name: "เอารูปออก 2" }).click();
  await expect(thumbs(page)).toHaveCount(1);

  // The removal is remembered, and the half-sent photo stays hidden.
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open("doonasite");
    open.onsuccess = () => {
      const all = open.result.transaction("drafts").objectStore("drafts").getAll();
      all.onsuccess = () => resolve(all.result[0]?.removed?.length ?? 0);
    };
  }))).toBe(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "ตรวจก่อนส่ง" })).toBeEnabled({ timeout: 20_000 });
  await expect(thumbs(page)).toHaveCount(1);

  await send(page);
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
});

test("a file that could never upload is refused when chosen, with the reason", async ({ page }) => {
  await openForm(page);
  await page.locator("input[type=file]").setInputFiles([
    ...photos(1),
    { name: "big.heic", mimeType: "image/heic", buffer: Buffer.alloc(16 * 1024 * 1024, 1) },
  ]);
  await expect(page.getByRole("alert").filter({ hasText: "15 MB" })).toBeVisible();
  await expect(thumbs(page)).toHaveCount(1);
  await write(page);
  await send(page);
  await expect(page.getByRole("heading", { name: "ส่งแล้ว" })).toBeVisible({ timeout: 20_000 });
});

test("progress is shown and checking waits while photos are prepared", async ({ page }) => {
  await openForm(page);
  await page.locator("input[type=file]").setInputFiles(photos(30));
  await expect(page.getByText(/กำลังเตรียมรูป/)).toBeVisible();
  await expect(page.getByRole("button", { name: "ตรวจก่อนส่ง" })).toBeDisabled();
  await expect(thumbs(page)).toHaveCount(30, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "ตรวจก่อนส่ง" })).toBeEnabled();
});

const task = "10000000-0000-4000-8000-000000000006";
const clearUpdates = async () => ok(await admin().from("task_updates").delete().eq("assignment_id", task).select());

async function openTask(page: Page) {
  await page.goto("/auth/login?lang=th");
  await page.locator("[name=email]").fill("phase1-contractor@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
  await page.goto("/work/" + task);
}
const sendUpdate = (page: Page) => page.getByRole("button", { name: "ส่งให้ทีมไซต์ตรวจ" }).click();

test.describe("contractor", () => {
  test.beforeEach(clearUpdates);
  test.afterAll(clearUpdates);

  test("an oversized file stops the send with the reason", async ({ page }) => {
    await openTask(page);
    await page.locator("input[type=file]").setInputFiles([
      ...photos(1),
      { name: "big.heic", mimeType: "image/heic", buffer: Buffer.alloc(16 * 1024 * 1024, 1) },
    ]);
    await page.getByLabel("ทำอะไรไปบ้าง").fill("ทดสอบไฟล์ใหญ่");
    await sendUpdate(page);
    await expect(page.getByRole("alert").filter({ hasText: "15 MB" })).toBeVisible({ timeout: 20_000 });
    expect(ok(await admin().from("task_updates").select("id").eq("assignment_id", task))).toHaveLength(0);
  });

  // Sends three photos; the second upload fails.
  async function failSecond(page: Page) {
    await openTask(page);
    const tried: string[] = [];
    await page.route("**/storage/v1/object/task-files/**", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      tried.push(route.request().url().split("/").pop()!);
      return tried.length === 2
        ? route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"server error"}' })
        : route.continue();
    });
    await page.locator("input[type=file]").setInputFiles(photos(3));
    await page.getByLabel("ทำอะไรไปบ้าง").fill("ทดสอบส่งซ้ำ");
    await sendUpdate(page);
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible({ timeout: 20_000 });
    return tried;
  }
  const rows = async () => ok(await admin().from("task_files").select("id").eq("assignment_id", task));

  test("a retry uploads only what is missing", async ({ page }) => {
    const tried = await failSecond(page);
    await page.getByLabel("ทำอะไรไปบ้าง").fill("ข้อความที่แก้หลังส่งล้ม");
    await sendUpdate(page);
    await expect(page.getByText("รอทีมไซต์ตรวจ")).toBeVisible({ timeout: 20_000 });
    expect(tried).toHaveLength(4); // 1 ok, 2 fails; retry: 2 and 3 only
    expect(tried.filter((id) => id === tried[0])).toHaveLength(1);
    expect(await rows()).toHaveLength(3);
    expect(ok(await admin().from("task_updates").select("body").eq("assignment_id", task)))
      .toEqual([{ body: "ข้อความที่แก้หลังส่งล้ม" }]);
  });

  test("photos swapped out after a failed send are not sent", async ({ page }) => {
    await failSecond(page);
    await page.locator("input[type=file]").setInputFiles(photos(1));
    await sendUpdate(page);
    await expect(page.getByText("รอทีมไซต์ตรวจ")).toBeVisible({ timeout: 20_000 });
    expect(await rows()).toHaveLength(1);
  });
});
