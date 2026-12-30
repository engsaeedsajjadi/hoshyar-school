/** Full path by real clicks: manager → new student → placement → practice → report card. Screenshots go to results/screenshots. */
import { expect, test, type Locator, type Page } from "@playwright/test";

const admin = { user: process.env.E2E_ADMIN_USER ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "", oneTime: process.env.E2E_ADMIN_ONETIME ?? "" };
test.skip(!admin.user || !admin.password, "E2E_ADMIN_USER and E2E_ADMIN_PASSWORD are not set");
const PASSWORD = "Browser-Test-Phrase-58";

async function login(page: Page, user: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("نام کاربری").fill(user);
  await page.getByLabel("رمز عبور", { exact: true }).fill(password);
  const done = page.waitForResponse((r) => r.url().endsWith("/api/auth/login"));
  await page.getByRole("button", { name: "ورود", exact: true }).click();
  const status = (await done).status();
  if (status === 200) await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return status;
}
async function changePassword(page: Page, current: string, next: string) {
  await page.getByLabel("رمز فعلی").fill(current);
  await page.getByLabel("رمز تازه", { exact: true }).fill(next);
  await page.getByLabel(/تکرار/).fill(next);
  await page.getByRole("button", { name: "ذخیره رمز تازه" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/change-password"));
}
/** Collects crashes, console errors and server errors of one tab. */
function watch(page: Page, problems: string[]) {
  page.on("pageerror", (e) => problems.push(`crash ${page.url()}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console ${page.url()}: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`); });
}
/** Gives some answer to whatever kind of question is on the screen. */
async function answer(form: Locator) {
  const radio = form.getByRole("radio").first(), box = form.getByRole("textbox").first(), words = form.locator('[aria-label="واژه‌ها"] button');
  if (await radio.count()) await radio.check();
  else if (await words.count()) while (await words.count()) await words.first().click();
  else await box.fill("1");
}

test("manager, new student, placement, practice and report card", async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const problems: string[] = [], overflow: string[] = [];
  const shot = async (p: Page, name: string) => {
    await p.waitForLoadState("networkidle");
    const extra = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (extra > 1) overflow.push(`${name}: ${extra}px`);
    await p.screenshot({ path: `results/screenshots/${info.project.name}-${name}.png`, fullPage: true, animations: "disabled" });
  };
  watch(page, problems);

  await page.goto("/login");
  await shot(page, "01-login");
  if ((await login(page, admin.user, admin.password)) !== 200) {
    expect(await login(page, admin.user, admin.oneTime), "manager sign-in with the one-time password").toBe(200);
    await changePassword(page, admin.oneTime, admin.password);
  }
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.locator("h1")).toBeVisible();
  await shot(page, "02-admin-home");

  await page.goto("/admin/students");
  await page.getByRole("button", { name: "دانش‌آموز تازه" }).click();
  const dialog = page.getByRole("dialog"), username = `pw.${info.project.name}.${Date.now().toString(36)}`;
  await dialog.getByLabel("نام و نام خانوادگی").fill(`دانش‌آموز آزمایشی ${info.project.name}`);
  await dialog.getByLabel("نام کاربری").fill(username);
  await dialog.getByLabel("شناسه دانش‌آموز").fill(username.replaceAll(".", "-"));
  await dialog.getByRole("button", { name: "ساختن حساب" }).click();
  const oneTime = (await dialog.getByTestId("one-time-password").innerText()).trim();
  await dialog.getByRole("button", { name: "بستن" }).last().click();
  await expect(page.getByText(username).first()).toBeVisible();
  await shot(page, "03-admin-students");

  const s = await (await browser.newContext()).newPage();
  watch(s, problems);
  expect(await login(s, username, oneTime)).toBe(200);
  await changePassword(s, oneTime, PASSWORD);
  await expect(s).toHaveURL(/dashboard/);
  await shot(s, "04-dashboard");

  await s.getByRole("button", { name: "شروع تعیین سطح" }).first().click();
  await s.waitForURL(/\/attempt\//);
  const result = s.getByRole("heading", { name: /سطح تو در/ }), skip = s.getByRole("button", { name: "بلد نیستم" });
  await expect(skip).toBeVisible();
  await shot(s, "05-placement-question");
  let asked = 0;
  while (!(await result.isVisible())) {
    expect(++asked, "placement must end").toBeLessThan(80);
    const form = s.locator("form").filter({ has: skip }), saved = s.waitForResponse((r) => r.url().endsWith("/api/assessments/answer"));
    const reloaded = s.waitForResponse((r) => /\/api\/assessments\/[0-9a-f-]{36}$/.test(r.url()) && r.request().method() === "GET");
    if (await form.getByRole("radio").count()) { await answer(form); await s.getByRole("button", { name: "بعدی" }).click(); }
    else await skip.click();
    expect((await saved).status()).toBe(200);
    await reloaded;
    await expect(result.or(skip.and(s.locator(":enabled")))).toBeVisible();
  }
  await shot(s, "06-placement-result");

  await s.goto("/exams");
  await s.locator("details summary").first().click();
  await shot(s, "07-exams");
  await s.locator("details[open]").getByRole("button", { name: "تمرین", exact: true }).first().click();
  await s.waitForURL(/\/attempt\//);
  const check = s.getByRole("button", { name: /^بررسی (پاسخ|دوباره)$/ }), retry = s.getByRole("button", { name: "دوباره امتحان می‌کنم" });
  const next = s.getByRole("button", { name: "سؤال بعدی" }), finish = s.getByRole("button", { name: "دیدن نتیجه" });
  await expect(check).toBeVisible();
  let answered = 0, pictured = false;
  for (let step = 0; step < 100; step++) {
    await expect(check.or(retry).or(next).or(finish).first()).toBeVisible();
    if (await finish.isVisible()) break;
    if (await next.isVisible()) { await next.click(); continue; }
    if (await retry.isVisible()) await retry.click();
    await answer(s.locator("form").filter({ has: check }));
    const saved = s.waitForResponse((r) => r.url().endsWith("/api/assessments/answer"));
    await check.click();
    expect((await saved).status()).toBe(200);
    await expect(check).toBeHidden();
    answered++;
    if (!pictured) { pictured = true; await shot(s, "08-practice-feedback"); }
  }
  expect(answered).toBeGreaterThan(0);
  await finish.click();
  await expect(s.getByText(/^نمره .+ از /).first()).toBeVisible();
  await shot(s, "09-practice-result");

  await s.goto("/report");
  await expect(s.locator("h1")).toBeVisible();
  await shot(s, "10-report-card");
  await s.goto("/class/english");
  await expect(s.locator("h1").first()).toBeVisible();
  await shot(s, "11-class");

  await page.goto("/admin/students");
  await page.getByRole("row").filter({ hasText: username }).getByRole("link").click();
  await page.waitForURL(/\/admin\/students\/.+/);
  await shot(page, "12-admin-student-report");

  info.annotations.push({ type: "counts", description: `placement ${asked}, practice answers ${answered}` });
  console.log(`[${info.project.name}] placement questions: ${asked}, practice answers: ${answered}`);
  expect.soft(overflow, "pages with sideways scroll").toEqual([]);
  expect.soft(problems, "errors seen in the browser").toEqual([]);
});
