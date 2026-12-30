/** One click on "try again" must only open the question again; it must not send the old answer as the second try. */
import { expect, test } from "@playwright/test";

const admin = { user: process.env.E2E_ADMIN_USER ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "" };
test.skip(!admin.user || !admin.password, "E2E_ADMIN_USER and E2E_ADMIN_PASSWORD are not set");

test("try again does not submit by itself", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  expect((await page.request.post("/api/auth/login", { data: { username: admin.user, password: admin.password }, headers })).status()).toBe(200);
  const username = `pw_${Date.now().toString(36)}`;
  const made = await (await page.request.post("/api/admin/students", { data: { fullName: "دانش‌آموز تلاش دوباره", username, studentNumber: username.replace("_", "-"), classId: null }, headers })).json();
  const s = await (await browser.newContext()).newPage(), api = s.context().request;
  await api.post("/api/auth/login", { data: { username, password: made.password }, headers });
  await api.post("/api/auth/change-password", { data: { currentPassword: made.password, newPassword: "Browser-Test-Phrase-58" }, headers });

  const sent: string[] = [];
  s.on("request", (r) => { if (r.url().endsWith("/api/assessments/answer")) sent.push(r.postData() ?? ""); });
  const retry = s.getByRole("button", { name: "دوباره امتحان می‌کنم" });
  // A random choice may be right; then take a fresh exercise on the next topic.
  for (let topic = 0; topic < 6 && !(await retry.isVisible()); topic++) {
    await s.goto("/exams");
    await s.locator("details summary").first().click();
    await s.locator("details[open]").getByRole("button", { name: "تمرین", exact: true }).nth(topic).click();
    await s.waitForURL(/\/attempt\//);
    const radio = s.getByRole("radio").last(), box = s.getByRole("textbox").first();
    await expect(radio.or(box).first()).toBeVisible();
    if (await radio.count()) await radio.check(); else await box.fill("999999");
    const saved = s.waitForResponse((r) => r.url().endsWith("/api/assessments/answer"));
    await s.getByRole("button", { name: "بررسی پاسخ" }).click();
    await saved;
    await s.waitForTimeout(500);
  }
  await expect(retry).toBeVisible();
  const before = sent.length;
  await retry.click();
  await s.waitForTimeout(2000);
  expect(sent.length - before, "answers sent by clicking try again").toBe(0);
  await expect(s.getByRole("button", { name: "بررسی دوباره" })).toBeEnabled();
});
