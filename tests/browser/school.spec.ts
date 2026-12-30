import { expect, test, type Page } from "@playwright/test";

const admin = { user: process.env.E2E_ADMIN_USER ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "" };
test.skip(!admin.user || !admin.password, "E2E_ADMIN_USER and E2E_ADMIN_PASSWORD are not set");
const PASSWORD = "Browser-Test-Phrase-58";

async function login(page: Page, user: string, password: string) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle"); // text typed before the page is ready is lost
  await page.getByLabel("نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ورود" }).click();
}
async function fits(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `sideways scroll on ${page.url()}`).toBeLessThanOrEqual(1);
}

test("a manager makes an account and the student reaches the class", async ({ page, browser }) => {
  await login(page, admin.user, admin.password);
  await expect(page).toHaveURL(/\/admin/);
  const api = async (path: string, data: object) => (await page.request.post(`/api${path}`, { data, headers: { Origin: new URL(page.url()).origin } })).json();
  const username = `pw_${Date.now().toString(36)}`, made = await api("/admin/students", { fullName: "دانش‌آموز مرورگر", username, studentNumber: username.replace("_", "-"), classId: null });
  for (const p of ["", "/students", "/classes", "/ai-teachers", "/usage", "/settings", "/sources", "/questions", "/grading"]) { await page.goto(`/admin${p}`); await expect(page.locator("h1")).toBeVisible(); await fits(page); }

  const s = await (await browser.newContext()).newPage(), errors: string[] = [];
  s.on("pageerror", (e) => errors.push(e.message));
  await login(s, username, made.password);
  await expect(s).toHaveURL(/change-password/);
  await s.waitForLoadState("networkidle");
  await s.getByLabel("رمز فعلی").fill(made.password);
  await s.getByLabel("رمز تازه", { exact: true }).fill(PASSWORD);
  await s.getByLabel(/تکرار/).fill(PASSWORD);
  await s.getByRole("button", { name: /ذخیره|تغییر/ }).click();
  await expect(s).toHaveURL(/dashboard/);
  await expect(s.locator("html")).toHaveAttribute("dir", "rtl");
  for (const p of ["/dashboard", "/plan", "/exams", "/report", "/account", "/class/english", "/class/arabic", "/class/math"]) { await s.goto(p); await expect(s.locator("h1").first()).toBeVisible(); await fits(s); }
  expect(errors).toEqual([]);
});
