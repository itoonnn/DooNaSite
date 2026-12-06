import { test, expect } from "@playwright/test";
// sites: staff sites on the today page; a1: can open assignment a1 and its file.
const cases: Record<string, { sites: string[]; tasks: string[]; a1: boolean }> = {
  foreman: { sites: ["Site A"], tasks: [], a1: true },
  sitehead: { sites: ["Site B"], tasks: [], a1: false },
  chief: { sites: ["Site A", "Site B"], tasks: [], a1: true },
  contractor: { sites: [], tasks: ["a1"], a1: true },
  waiting: { sites: [], tasks: [], a1: false },
  mixed: { sites: ["Site A", "Site B"], tasks: [], a1: true },
};
for (const [role, { sites, tasks, a1 }] of Object.entries(cases))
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
      await expect(page.locator(".site-name")).toHaveText(sites);
      await expect(page.locator(".link-row")).toHaveText(tasks);
      if (!sites.length && !tasks.length)
        await expect(page.getByText("รอรับสิทธิ์จากผู้ดูแล")).toBeVisible();
      const id = "10000000-0000-4000-8000-000000000006";
      await page.goto("/work/" + id);
      if (a1)
        await expect(page.getByRole("heading", { name: "a1" })).toBeVisible();
      else
        await expect(
          page.getByRole("link", { name: "เปิดไฟล์แนบ" }),
        ).toHaveCount(0);
      expect((await page.request.get("/api/files/" + id)).status()).toBe(
        a1 ? 200 : 404,
      );
      await page.goto("/account");
      await page.getByRole("button", { name: /ออกจากระบบ/ }).click();
      await expect(page).toHaveURL(/auth\/login/);
      await login();
    },
  );
