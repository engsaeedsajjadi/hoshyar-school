/**
 * Starts the built app once per test group, each with its own database and its
 * own test stand-in for Cloudflare, and runs the groups at the same time.
 *   npm run build && npm run test:http            all groups
 *   npm run test:http -- security                 one group
 * Needs a PostgreSQL server where databases may be created: TEST_DATABASE_URL.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { startBookSite } from "./support/book-site";
import { testAuthority } from "./support/certs";
import { startMock } from "./support/mock-cloudflare";

const admin = process.env.TEST_DATABASE_URL;
if (!admin) { console.error("TEST_DATABASE_URL is not set, for example postgres://postgres:postgres@localhost:5460/postgres"); process.exit(2); }
if (!existsSync(".next/BUILD_ID")) { console.error("Run `npm run build` first."); process.exit(2); }
const all = readdirSync("tests/http").filter((f) => f.endsWith(".test.ts")).map((f) => f.replace(".test.ts", "")), wanted = process.argv.slice(2);
const groups = wanted.length ? all.filter((g) => wanted.includes(g)) : all;
const bin = (n: string) => path.resolve("node_modules", n);

function run(args: string[], env: NodeJS.ProcessEnv, label: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out: `\n===== ${label} =====\n${out}` }));
  });
}
async function group(name: string, i: number) {
  const dbName = `hoshyar_test_${process.pid}_${i}`, port = 4100 + i * 2, mockPort = port + 1, url = new URL(admin!);
  const sql = async (q: string) => { const c = new Client({ connectionString: admin }); await c.connect(); try { await c.query(q); } finally { await c.end(); } };
  await sql(`create database ${dbName}`);
  url.pathname = `/${dbName}`;
  const { CLOUDFLARE_ACCOUNT_ID: _a, CLOUDFLARE_API_TOKEN: _b, CLOUDFLARE_ANALYTICS_TOKEN: _c, ...inherited } = process.env;
  const env: NodeJS.ProcessEnv = {
    ...inherited, NODE_ENV: "production", DATABASE_URL: url.href, APP_URL: `http://localhost:${port}`, APP_ENCRYPTION_KEY: randomBytes(32).toString("hex"), STORAGE_DIR: await mkdtemp(path.join(tmpdir(), "hs-test-")), CRON_SECRET: randomBytes(16).toString("hex"),
    HOSHYAR_TEST_MODE: "true", HOSHYAR_TEST_AI_URL: `http://127.0.0.1:${mockPort}`, AI_RETRY_BASE_MS: "20", AI_REQUEST_TIMEOUT_MS: "15000", AI_MAX_CONCURRENCY: "3", AI_QUEUE_TIMEOUT_MS: "20000", DB_POOL_MAX: "8", TEST_BOSS_USER: "boss", TEST_BOSS_PASSWORD: "Test-Only-Boss-Phrase-91",
  };
  // Only this group talks to the stand-in for the official book site; the others would fail if they tried to reach it.
  const authority = name === "books" ? testAuthority() : null, site = authority ? await startBookSite(authority.issue(["chap.sch.ir", "www.chap.sch.ir", "files.booksite.example"])) : null;
  if (site) Object.assign(env, { HOSHYAR_TEST_BOOKSITE_PORT: String(site.port), HOSHYAR_TEST_BOOKSITE_CA: authority!.caFile });
  let app: ChildProcess | undefined, log = "";
  const mock = await startMock(mockPort);
  try {
    const tsx = bin("tsx/dist/cli.mjs");
    for (const s of ["scripts/migrate.ts", "scripts/seed.ts", "tests/support/make-boss.ts"]) { const r = await run([tsx, s], env, s); if (r.code) return { name, code: 1, out: r.out }; }
    app = spawn(process.execPath, [bin("next/dist/bin/next"), "start", "-p", String(port)], { env, stdio: ["ignore", "pipe", "pipe"] });
    app.stdout!.on("data", (d) => (log += d)); app.stderr!.on("data", (d) => (log += d));
    for (let t = 0; ; t++) { if (await fetch(`${env.APP_URL}/api/health`).then((r) => r.ok, () => false)) break; if (t > 150) return { name, code: 1, out: `${name}: the app did not start\n${log}` }; await new Promise((r) => setTimeout(r, 200)); }
    const r = await run([bin("vitest/vitest.mjs"), "run", "--project", "http", `tests/http/${name}.test.ts`], { ...env, NODE_ENV: "test", NO_COLOR: "1", FORCE_COLOR: undefined }, name);
    const errors = log.split("\n").filter((l) => /\[(api|teach|stream)\]|Error/.test(l)).slice(0, 25);
    return { name, code: r.code, out: r.out + (errors.length ? `\n--- app log (${name}) ---\n${errors.join("\n")}\n` : "") };
  } finally {
    if (app && app.exitCode === null) { app.kill("SIGTERM"); await new Promise((r) => { app!.on("exit", r); setTimeout(() => { app!.kill("SIGKILL"); r(null); }, 4000); }); }
    await mock.close();
    await site?.close();
    await sql(`drop database if exists ${dbName} with (force)`);
  }
}
Promise.all(groups.map(group)).then((rs) => {
  for (const r of rs) console.log(r.out);
  console.log("\n" + rs.map((r) => `${r.code ? "FAIL" : "ok  "} ${r.name}`).join("\n"));
  process.exit(rs.some((r) => r.code) || !rs.length ? 1 : 0);
});
