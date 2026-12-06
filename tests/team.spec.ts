import { test, expect, type Browser, type Page } from "@playwright/test";
import { admin, ok, password } from "../scripts/fixtures.mjs";

const invitee = "invitee-ui-" + Date.now() + "@example.test";
const siteA = "10000000-0000-4000-8000-000000000003";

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
test.afterAll(async () => {
  ok(await admin().from("assignments").delete().like("title", "ทดสอบงาน %"));
  const users = ok(await admin().auth.admin.listUsers({ perPage: 1000 })).users;
  for (const u of users.filter((u: { email?: string }) => u.email?.startsWith("invitee-ui-"))) {
    ok(await admin().auth.admin.deleteUser(u.id));
  }
});

test("a chief invites a Khmer-speaking foreman by link; the foreman joins and can be removed", async ({ browser }) => {
  const chief = await as(browser, "chief");
  await chief.goto(`/sites/${siteA}/settings`);
  await chief.getByRole("link", { name: "ทีม คำเชิญ และงานผู้รับเหมา" }).click();
  await expect(chief.getByRole("heading", { name: "ทีมและคำเชิญ", level: 1 })).toBeVisible();

  const form = chief.locator("section.card").filter({ hasText: "เชิญคนเข้าไซต์" });
  await form.getByLabel("อีเมลของคนที่เชิญ").fill(invitee);
  await form.getByLabel("ภาษาของคนที่เชิญ").selectOption("km");
  await form.getByRole("button", { name: "สร้างลิงก์เชิญ" }).click();
  const linkBox = form.getByLabel("ลิงก์เชิญ");
  await expect(linkBox).toHaveValue(/\/auth\/join\/[0-9a-f]{48}\?lang=km$/);
  const link = await linkBox.inputValue();

  // The invitee opens the link in Khmer, sets a password and lands on the site.
  const newcomer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await newcomer.goto(new URL(link).pathname + new URL(link).search);
  await expect(newcomer.getByRole("heading", { name: "អ្នកត្រូវបានអញ្ជើញចូលការដ្ឋាន" })).toBeVisible();
  await expect(newcomer.locator("[name=email]")).toHaveValue(invitee);
  await newcomer.locator("[name=password]").fill(password!);
  await newcomer.getByRole("button", { name: "ចាប់ផ្តើម" }).click();
  await expect(newcomer).toHaveURL(/workspace/);
  await expect(newcomer.locator(".site").filter({ hasText: "Site A" })).toBeVisible();

  // The used link is spent.
  const again = await (await browser.newContext()).newPage();
  await again.goto(new URL(link).pathname + "?lang=th");
  await expect(again.getByRole("heading", { name: "ลิงก์นี้ใช้ไม่ได้แล้ว" })).toBeVisible();

  // The chief sees them on the team and removes them; access ends at once.
  await chief.reload();
  const row = chief.locator(".team-row").filter({ hasText: invitee });
  await expect(row).toBeVisible();
  await row.getByText("นำออก", { exact: true }).click();
  await row.getByRole("button", { name: /ยืนยันนำออก/ }).click();
  await expect(chief.locator(".team-row").filter({ hasText: invitee })).toHaveCount(0);
  await newcomer.reload();
  await expect(newcomer.locator(".site").filter({ hasText: "Site A" })).toHaveCount(0);
});

test("a site head adds a contractor task and gets an invite link for it", async ({ browser }) => {
  const sitehead = await as(browser, "sitehead");
  await sitehead.goto("/sites/10000000-0000-4000-8000-000000000004/team");
  await expect(sitehead.getByRole("heading", { name: "เชิญคนเข้าไซต์" })).toHaveCount(0);
  const title = "ทดสอบงาน " + Date.now();
  await sitehead.getByLabel("เพิ่มงาน").fill(title);
  await sitehead.getByRole("button", { name: "เพิ่มงาน" }).click();
  const task = sitehead.locator(".team-task").filter({ hasText: title });
  await task.getByRole("button", { name: "เชิญผู้รับเหมาสำหรับงานนี้" }).click();
  await task.getByLabel("อีเมลของคนที่เชิญ").fill(invitee.replace("ui-", "ui-c-"));
  await task.getByRole("button", { name: "สร้างลิงก์เชิญ" }).click();
  await expect(task.getByLabel("ลิงก์เชิญ")).toHaveValue(/\/auth\/join\/[0-9a-f]{48}/);
  await sitehead.reload();
  await expect(sitehead.locator(".team-task").filter({ hasText: title })).toContainText("รอเปิดลิงก์:");
});
