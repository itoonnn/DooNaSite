import { test, expect } from "@playwright/test";
const cases: Record<string, string[]> = {
  foreman: ["a1", "a2"],
  sitehead: ["b1"],
  chief: ["a1", "a2", "b1"],
  contractor: ["a1"],
  waiting: [],
  mixed: ["a1", "a2", "b1"],
};
for (const [role, allowed] of Object.entries(cases))
  test(
    role + " password, refresh, deep link, file and logout",
    async ({ page }) => {
      await page.goto("/workspace");
      await expect(page).toHaveURL(/auth\/login/);
      async function login() {
        await page
          .locator("[name=email]")
          .fill("phase1-" + role + "@example.test");
        await page.locator("[name=password]").fill(process.env.TEST_PASSWORD!);
        await page
          .getByRole("button", { name: "เข้าสู่ระบบ", exact: true })
          .click();
        await expect(page).toHaveURL(/workspace/);
      }
      await login();
      await page.reload();
      await expect(page.locator("article a")).toHaveText(allowed);
      if (!allowed.length)
        await expect(page.getByText("รอรับสิทธิ์จากผู้ดูแล")).toBeVisible();
      const id = "10000000-0000-4000-8000-000000000006";
      await page.goto("/work/" + id);
      if (allowed.includes("a1"))
        await expect(page.getByRole("heading", { name: "a1" })).toBeVisible();
      else
        await expect(
          page.getByRole("link", { name: "เปิดไฟล์แนบ" }),
        ).toHaveCount(0);
      expect((await page.request.get("/api/files/" + id)).status()).toBe(
        allowed.includes("a1") ? 200 : 404,
      );
      await page.goto("/workspace");
      await page.getByRole("button", { name: /ออกจากระบบ/ }).click();
      await expect(page).toHaveURL(/auth\/login/);
      await login();
    },
  );
