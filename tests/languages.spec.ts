import { test, expect, type Browser, type Page } from "@playwright/test";
import { admin, ok, password, resetReports } from "../scripts/fixtures.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function signInAs(page: Page, role: string, button: string) {
  await page.locator("[name=email]").fill("phase1-" + role + "@example.test");
  await page.locator("[name=password]").fill(password!);
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page).toHaveURL(/workspace/);
}
async function chiefPage(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto("/auth/login");
  await signInAs(page, "chief", "เข้าสู่ระบบ");
  return page;
}
async function foremanId() {
  const users = ok(await admin().auth.admin.listUsers({ perPage: 1000 })).users;
  return users.find((u: { email?: string }) => u.email === "phase1-foreman@example.test")!.id;
}

test.setTimeout(120_000);
test.beforeEach(async () => {
  await resetReports();
  ok(await admin().from("profiles").update({ ui_lang: "km", review_lang: "km" }).eq("id", await foremanId()));
});
test.afterAll(async () => {
  await resetReports();
  ok(await admin().from("profiles").update({ ui_lang: "th", review_lang: null }).eq("id", await foremanId()));
});

test("a Khmer-speaking foreman reports without reading Thai; the office reads Thai", async ({ page, browser }) => {
  // Language is picked before signing in and kept for the whole session.
  await page.goto("/auth/login");
  await page.getByRole("radio", { name: "ខ្មែរ" }).click();
  await expect(page.getByRole("heading", { name: "ចូលគណនី" })).toBeVisible();
  await signInAs(page, "foreman", "ចូលគណនី");
  await expect(page.getByRole("heading", { name: "ការងារថ្ងៃនេះ" })).toBeVisible();

  await page.getByRole("link", { name: "ថតរូប និងកត់ត្រាការងារ" }).click();
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("radio", { name: "ខ្មែរ" })).toBeChecked();
  await page.locator("textarea").first().fill("ចាក់បេតុងគ្រឹះ F1 ចំនួន 3 m3");
  await page.getByRole("radio", { name: "Foundation" }).or(page.getByRole("radio", { name: "គ្រឹះ" })).first().click();
  await page.getByRole("button", { name: "ពិនិត្យមុនផ្ញើ" }).click();
  // Original, the Thai that will be sent, and the back-translation to confirm meaning.
  await expect(page.locator(".tr-label").first()).toContainText("អត្ថបទដើម");
  await expect(page.getByText("[th] ចាក់បេតុងគ្រឹះ F1 ចំនួន 3 m3")).toBeVisible();
  await expect(page.getByText("ការបកប្រែពីរបាយការណ៍ភាសាថៃ")).toBeVisible();
  await expect(page.getByText("លេខត្រូវនឹងអត្ថបទដើម")).toBeVisible();
  await page.getByRole("button", { name: "ផ្ញើ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "បានផ្ញើ" })).toBeVisible({ timeout: 20_000 });

  // The office sees the Thai report with the original one tap away, and asks for more.
  const chief = await chiefPage(browser);
  await chief.locator(".site").filter({ hasText: "Site A" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await expect(chief.getByText("[th] ចាក់បេតុងគ្រឹះ F1 ចំនួន 3 m3")).toBeVisible();
  await expect(chief.getByText("แปลจากខ្មែរ")).toBeVisible();
  await chief.getByPlaceholder("บอกสิ่งที่ต้องเพิ่มหรือแก้").fill("ขอรูปมุมกว้าง");
  await chief.getByRole("button", { name: "ขอข้อมูลเพิ่ม" }).click();
  await expect(chief.getByText("ขอรูปมุมกว้าง")).toBeVisible();

  // The foreman reads the request in Khmer and sees their own words.
  await page.goto(new URL(chief.url()).pathname);
  await expect(page.getByText("[km] ขอรูปมุมกว้าง")).toBeVisible();
  await expect(page.getByText("ចាក់បេតុងគ្រឹះ F1 ចំនួន 3 m3", { exact: true })).toBeVisible();
});

test("untranslatable text is sent as the original and flagged for a language check", async ({ page, browser }) => {
  await page.goto("/auth/login?lang=km");
  await expect(page.getByRole("heading", { name: "ចូលគណនី" })).toBeVisible();
  await signInAs(page, "foreman", "ចូលគណនី");
  await page.getByRole("link", { name: "ថតរូប និងកត់ត្រាការងារ" }).click();
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await page.locator("textarea").first().fill("ពាក្យពិសេស #fail");
  await page.getByRole("radio", { name: "គ្រឹះ" }).click();
  await page.getByRole("button", { name: "ពិនិត្យមុនផ្ញើ" }).click();
  await expect(page.getByText(/បកប្រែមិនបាន/)).toBeVisible();
  await page.getByRole("button", { name: "ផ្ញើ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "បានផ្ញើ" })).toBeVisible({ timeout: 20_000 });

  const chief = await chiefPage(browser);
  await chief.locator(".site").filter({ hasText: "Site A" }).getByRole("link", { name: "ดูรายงาน" }).click();
  await expect(chief.getByText(/รอตรวจภาษา/)).toBeVisible();
  await expect(chief.getByText("ពាក្យពិសេស #fail")).toBeVisible();
});

test("each language opens from a link and switches from the login page", async ({ page }) => {
  for (const [lang, heading] of [["lo", "ເຂົ້າລະບົບ"], ["my", "အကောင့်ဝင်ရန်"], ["en", "Sign in"], ["th", "เข้าสู่ระบบ"]]) {
    await page.goto("/auth/login?lang=" + lang);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
  }
});
