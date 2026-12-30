/**
 * Live check, run by the owner of the Cloudflare account:  npm run ai:check   or   docker compose run --rm ai-check
 * Connection, the three teachers, then both models on the same questions.
 * Stays inside the app's daily limit. The result files hold no token or account id.
 */
import "./load-env";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../src/server/db";
import { env } from "../src/server/env";
import { runEvaluation, toMarkdown } from "../src/evaluation/run";

async function main() {
  const report = await runEvaluation({ log: console.log });
  const json = JSON.stringify(report, null, 2), md = toMarkdown(report), e = env();
  // Last line of defence: better no file than a file with a secret in it.
  for (const s of [e.CLOUDFLARE_API_TOKEN, e.CLOUDFLARE_ACCOUNT_ID, e.CLOUDFLARE_ANALYTICS_TOKEN]) if (s && (json.includes(s) || md.includes(s))) throw new Error("نتیجه مقدار محرمانه داشت و ذخیره نشد.");
  const dir = path.resolve("results"), name = `ai-check-${report.startedAt.slice(0, 16).replace(/[:T]/g, "-")}`;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${name}.json`), json); await writeFile(path.join(dir, `${name}.md`), md);
  console.log(`\nاتصال: ${report.connection.ok ? "برقرار" : "ناموفق " + (report.connection.error ?? "")}\nمعلم‌ها: ${report.teachers.filter((t) => t.ok).length} از ۳`);
  for (const s of report.summary) console.log(`${s.model}: درستی ${s.accuracyPercent ?? "—"}%، ریاضی ${s.mathAccuracyPercent ?? "—"}%، زمان ${s.medianLatencyMs ?? "—"} ms`);
  if (report.stopped) console.log(`ناتمام: ${report.stopped}`);
  console.log(`\nنتیجه در results/${name}.md و results/${name}.json ذخیره شد. توکن و شناسه حساب در آن‌ها نیست.`);
  return report.connection.ok && !report.stopped ? 0 : 1;
}
main().then(async (code) => { await pool().end(); process.exit(code); }, async (e) => { console.error((e as Error).message); await pool().end().catch(() => {}); process.exit(1); });
