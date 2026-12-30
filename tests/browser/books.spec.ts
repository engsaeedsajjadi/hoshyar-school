/**
 * How the two textbook pages look and fit. It only looks: no book is uploaded, approved or activated, so it is safe on an
 * app that already holds the real books. The review page is opened when at least one book is there.
 */
import { expect, test, type Page } from "@playwright/test";

const admin = { user: process.env.E2E_ADMIN_USER ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "" };
test.skip(!admin.user || !admin.password, "E2E_ADMIN_USER and E2E_ADMIN_PASSWORD are not set");
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `sideways scroll on ${page.url()}`).toBeLessThanOrEqual(1);

test("the textbook pages show the three books and their review", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("نام کاربری").fill(admin.user);
  await page.getByLabel("رمز عبور", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "ورود" }).click();
  await expect(page).toHaveURL(/\/admin/);

  await page.goto("/admin/curriculum/sync");
  await expect(page.locator("h1")).toHaveText("همگام‌سازی خودکار کتاب‌های درسی");
  for (const name of ["کتاب ریاضی", "کتاب عربی", "کتاب انگلیسی"]) await expect(page.getByRole("heading", { name })).toBeVisible();
  await fits(page);

  const review = page.locator('a[href^="/admin/curriculum/books/"]').first();
  if (await review.count()) {
    await page.goto((await review.getAttribute("href"))!);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByText("SHA-256").first()).toBeVisible();
    await fits(page);
  }
  expect(errors).toEqual([]);
});
