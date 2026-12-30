/**
 * The only way this app reads the official book site. HTTPS with full
 * certificate checks, a list of allowed hosts, no private addresses, checked
 * redirects, limits on size and time. There is no switch that relaxes any of it.
 */
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { readFileSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { env } from "../env";

export const OFFICIAL_HOSTS = ["chap.sch.ir", "www.chap.sch.ir"];
export const AGENT = "HoshyarSchool-TextbookSync/1.1";

export type FetchCode =
  | "not_https" | "host_not_allowed" | "private_address" | "dns_failed" | "dns_temporary" | "tls_expired" | "tls_wrong_name" | "tls_untrusted" | "tls_failed"
  | "refused" | "reset" | "timeout" | "http_status" | "server_error" | "busy" | "access_restricted" | "human_check" | "robots_disallowed"
  | "redirect_blocked" | "redirect_insecure" | "too_many_redirects" | "too_large" | "wrong_type" | "not_pdf" | "incomplete";
/** Only these can go away by themselves within minutes or hours. */
const TEMPORARY: ReadonlySet<FetchCode> = new Set(["dns_temporary", "reset", "timeout", "server_error", "busy", "refused", "incomplete"]);
export const FETCH_ERRORS: Record<FetchCode, string> = {
  not_https: "نشانی باید با https شروع شود.", host_not_allowed: "این دامنه در فهرست دامنه‌های رسمی تأییدشده نیست.", private_address: "این دامنه به یک نشانی داخلی شبکه می‌رسد و باز نمی‌شود.",
  dns_failed: "نشانی سایت رسمی پیدا نشد (DNS).", dns_temporary: "سرویس DNS موقتاً جواب نداد.",
  tls_expired: "گواهی امنیتی سایت رسمی منقضی شده است.", tls_wrong_name: "گواهی امنیتی سایت رسمی برای دامنه دیگری صادر شده است.", tls_untrusted: "گواهی امنیتی سایت رسمی معتبر شناخته نشد.", tls_failed: "ارتباط امن با سایت رسمی برقرار نشد.",
  refused: "سایت رسمی اتصال را نپذیرفت.", reset: "ارتباط با سایت رسمی قطع شد.", timeout: "سایت رسمی در زمان مقرر جواب نداد.", http_status: "سایت رسمی این صفحه را نداد.", server_error: "سایت رسمی خطای داخلی داد.", busy: "سایت رسمی فعلاً درخواست بیشتری نمی‌پذیرد.",
  access_restricted: "سایت رسمی دسترسی این سرور را محدود کرده است.", human_check: "سایت رسمی بررسی «ربات نیستم» نشان داد. سامانه از آن رد نمی‌شود.", robots_disallowed: "سایت رسمی در robots.txt خواندن خودکار این بخش را نخواسته است.",
  redirect_blocked: "سایت به دامنه‌ای هدایت کرد که هنوز تأیید نشده است.", redirect_insecure: "سایت به یک نشانی بدون https هدایت کرد.", too_many_redirects: "تعداد هدایت‌ها بیش از حد بود.",
  too_large: "فایل از اندازه مجاز بزرگ‌تر است.", wrong_type: "سایت به‌جای PDF چیز دیگری فرستاد.", not_pdf: "فایل دریافتی PDF واقعی نیست.", incomplete: "فایل کامل نرسید.",
};
export class OfficialFetchError extends Error {
  constructor(public code: FetchCode, public detail: Record<string, unknown> = {}) { super(FETCH_ERRORS[code]); this.name = "OfficialFetchError"; }
  get temporary() { return TEMPORARY.has(this.code); }
}

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(net, bits, "ipv4");
// Everything outside 2000::/3 is refused below; these parts of it carry other addresses inside or are not public.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, bits, "ipv6");
export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !blocked.check(ip, "ipv4");
  if (kind !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPublicAddress(mapped[1]);
  return /^[23][0-9a-f]{3}:/i.test(ip) && !blocked.check(ip, "ipv6");
}

export type Dial = { port: number; ca: string };
/** Automated tests play the official site on this machine. The name, the certificate and every rule here are still checked. */
const testDial = (): Dial | null => {
  const e = env();
  return e.HOSHYAR_TEST_MODE && e.HOSHYAR_TEST_BOOKSITE_PORT && e.HOSHYAR_TEST_BOOKSITE_CA ? { port: e.HOSHYAR_TEST_BOOKSITE_PORT, ca: readFileSync(e.HOSHYAR_TEST_BOOKSITE_CA, "utf8") } : null;
};
export type Resolve = (host: string) => Promise<{ address: string; family: number }[]>;
export type OfficialRequest = {
  hosts: ReadonlySet<string>; maxBytes: number; timeoutMs: number; idleMs?: number; headers?: Record<string, string>;
  onProgress?: (received: number, total: number | null) => void | Promise<void>; dial?: Dial | null; resolve?: Resolve;
};
export type OfficialResponse = { status: number; headers: Record<string, string>; body: Buffer; url: string; hops: string[] };

/** The checks that need no network */
export function checkAddress(raw: string, hosts: ReadonlySet<string>): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new OfficialFetchError("host_not_allowed", { url: raw.slice(0, 200) }); }
  if (url.protocol !== "https:") throw new OfficialFetchError("not_https", { url: url.href });
  if (url.username || url.password || (url.port && url.port !== "443") || !hosts.has(url.hostname)) throw new OfficialFetchError("host_not_allowed", { host: url.hostname });
  url.hash = "";
  return url;
}
/** Addresses of a host. If any of them is private the whole name is refused, so a mixed answer cannot slip through. */
async function resolvePublic(host: string, resolve: Resolve) {
  let list: { address: string; family: number }[];
  try { list = await resolve(host); }
  catch (e) { const code = (e as { code?: string }).code; throw new OfficialFetchError(code === "EAI_AGAIN" || code === "ETIMEOUT" ? "dns_temporary" : "dns_failed", { host, code }); }
  if (!list.length) throw new OfficialFetchError("dns_failed", { host });
  if (list.some((a) => !isPublicAddress(a.address))) throw new OfficialFetchError("private_address", { host });
  return list[0];
}
function classify(e: NodeJS.ErrnoException, host: string): OfficialFetchError {
  const code = e.code ?? "", d = { host, code };
  if (code === "CERT_HAS_EXPIRED") return new OfficialFetchError("tls_expired", d);
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return new OfficialFetchError("tls_wrong_name", { ...d, names: String((e as { cert?: { subjectaltname?: string } }).cert?.subjectaltname ?? "").slice(0, 200) });
  if (/^(?:UNABLE_TO|SELF_SIGNED|DEPTH_ZERO|CERT_|INVALID_CA)/.test(code)) return new OfficialFetchError("tls_untrusted", d);
  if (/^(?:ERR_SSL|ERR_TLS|EPROTO)/.test(code)) return new OfficialFetchError("tls_failed", d);
  if (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH") return new OfficialFetchError("refused", d);
  if (code === "ETIMEDOUT") return new OfficialFetchError("timeout", d);
  return new OfficialFetchError("reset", d);
}

function once(url: URL, ip: { address: string; family: number }, o: OfficialRequest, dial: Dial | null, deadline: number): Promise<Omit<OfficialResponse, "hops">> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (e: OfficialFetchError) => { if (settled) return; settled = true; clearTimeout(total); req.destroy(); reject(e); };
    const total = setTimeout(() => fail(new OfficialFetchError("timeout", { host: url.hostname, limitMs: o.timeoutMs })), Math.max(1, deadline - Date.now()));
    const req = request({
      host: url.hostname, servername: url.hostname, port: dial?.port ?? 443, path: url.pathname + url.search, method: "GET", agent: false, rejectUnauthorized: true, ...(dial ? { ca: dial.ca } : {}),
      headers: { "User-Agent": AGENT, "Accept-Encoding": "identity", Host: url.hostname, ...o.headers },
      // Connects to the address that was checked. Asking DNS again could give another one.
      lookup: (_h, opts, cb) => { if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, a: object[]) => void)(null, [ip]); else (cb as (e: null, a: string, f: number) => void)(null, ip.address, ip.family); },
    }, (res) => {
      const headers = Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : v ?? ""])), length = headers["content-length"] ? Number(headers["content-length"]) : null;
      if (length !== null && length > o.maxBytes) return fail(new OfficialFetchError("too_large", { bytes: length, limit: o.maxBytes }));
      const parts: Buffer[] = [];
      let n = 0, told = 0;
      res.on("data", (d: Buffer) => {
        n += d.length;
        if (n > o.maxBytes) return fail(new OfficialFetchError("too_large", { limit: o.maxBytes }));
        parts.push(d);
        if (o.onProgress && n - told > 1_000_000) { told = n; void Promise.resolve(o.onProgress(n, length)).catch(() => {}); }
      });
      res.on("end", () => {
        if (settled) return;
        if (!res.complete || (length !== null && n !== length)) return fail(new OfficialFetchError("incomplete", { received: n, expected: length }));
        settled = true; clearTimeout(total); resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(parts), url: url.href });
      });
      res.on("error", () => fail(new OfficialFetchError("incomplete", { received: n, expected: length })));
      res.on("aborted", () => fail(new OfficialFetchError("incomplete", { received: n, expected: length })));
    });
    req.setTimeout(o.idleMs ?? 30_000, () => fail(new OfficialFetchError("timeout", { host: url.hostname, idle: true })));
    req.on("error", (e) => fail(classify(e, url.hostname)));
    req.end();
  });
}

export async function officialGet(address: string, o: OfficialRequest): Promise<OfficialResponse> {
  const dial = o.dial === undefined ? testDial() : o.dial, resolve: Resolve = o.resolve ?? (dial ? async () => [{ address: "127.0.0.1", family: 4 }] : (h) => lookup(h, { all: true })), deadline = Date.now() + o.timeoutMs, hops: string[] = [];
  let url = checkAddress(address, o.hosts);
  for (let i = 0; ; i++) {
    const ip = dial && !o.resolve ? (await resolve(url.hostname))[0] : await resolvePublic(url.hostname, resolve);
    const r = await once(url, dial ? { address: "127.0.0.1", family: 4 } : ip, o, dial, deadline);
    hops.push(url.href);
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      if (i >= 4) throw new OfficialFetchError("too_many_redirects", { hops });
      let next: URL;
      try { next = new URL(r.headers.location, url); } catch { throw new OfficialFetchError("redirect_blocked", { host: "?" }); }
      if (next.protocol !== "https:") throw new OfficialFetchError("redirect_insecure", { to: next.href.slice(0, 300) });
      if (!o.hosts.has(next.hostname)) throw new OfficialFetchError("redirect_blocked", { host: next.hostname, from: url.href });
      url = checkAddress(next.href, o.hosts);
      continue;
    }
    if (r.status === 429) throw new OfficialFetchError("busy", { status: 429, retryAfter: Number(r.headers["retry-after"]) || null });
    const page = /html/i.test(r.headers["content-type"] ?? "") ? r.body.subarray(0, 60_000).toString("utf8") : "";
    if (/captcha|cf-chl-|challenge-platform|ar-?captcha|hcaptcha|من ربات نیستم/i.test(page) && (r.status !== 200 || page.length < 20_000)) throw new OfficialFetchError("human_check", { status: r.status });
    if (r.status === 401 || r.status === 403 || r.status === 407 || r.status === 451) throw new OfficialFetchError("access_restricted", { status: r.status });
    if (r.status >= 500) throw new OfficialFetchError("server_error", { status: r.status });
    if (r.status !== 200 && r.status !== 304) throw new OfficialFetchError("http_status", { status: r.status, url: url.href });
    return { ...r, hops };
  }
}

// ---------- robots.txt ----------
export type Robots = { allows: (path: string) => boolean; delayMs: number };
export function parseRobots(text: string): Robots {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[]; delay: number }[] = [];
  let open = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(raw);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2];
    if (key === "user-agent") { if (!open) groups.push({ agents: [], rules: [], delay: 0 }); groups[groups.length - 1].agents.push(value.toLowerCase()); open = true; continue; }
    open = false;
    const g = groups[groups.length - 1];
    if (!g) continue;
    if ((key === "allow" || key === "disallow") && value) g.rules.push({ allow: key === "allow", path: value });
    if (key === "crawl-delay") g.delay = Number(value) || 0;
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && AGENT.toLowerCase().startsWith(a))), use = mine.length ? mine : groups.filter((g) => g.agents.includes("*")), rules = use.flatMap((g) => g.rules);
  const match = (p: string, path: string) => new RegExp(`^${p.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "$").replace(/\$(?!$)/g, "\\$")}`).test(path);
  return { delayMs: Math.min(30_000, Math.max(0, ...use.map((g) => g.delay * 1000))), allows: (path) => { const hit = rules.filter((r) => match(r.path, path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0]; return !hit || hit.allow; } };
}
const robotsCache = new Map<string, { at: number; robots: Robots }>();
/** A missing robots.txt allows everything; one that cannot be read stops us, as the standard asks. */
export async function robotsOf(host: string, o: OfficialRequest): Promise<Robots> {
  const known = robotsCache.get(host);
  if (known && Date.now() - known.at < 3_600_000) return known.robots;
  let text = "";
  try { text = (await officialGet(`https://${host}/robots.txt`, { ...o, maxBytes: 500_000 })).body.toString("utf8"); }
  catch (e) { if (!(e instanceof OfficialFetchError && e.code === "http_status")) throw e; }
  const robots = parseRobots(text);
  robotsCache.set(host, { at: Date.now(), robots });
  return robots;
}

// ---------- the book file ----------
export type BookFile = { body: Buffer; url: string; hops: string[]; etag: string | null; lastModified: string | null; genericType: boolean };
/** Downloads one PDF. Returns null when the site confirms that the known file has not changed. */
export async function downloadBook(address: string, o: OfficialRequest & { known?: { etag: string | null; lastModified: string | null } }): Promise<BookFile | null> {
  const url = checkAddress(address, o.hosts);
  if (!(await robotsOf(url.hostname, o)).allows(url.pathname + url.search)) throw new OfficialFetchError("robots_disallowed", { path: url.pathname });
  const headers: Record<string, string> = { Accept: "application/pdf" };
  if (o.known?.etag) headers["If-None-Match"] = o.known.etag; else if (o.known?.lastModified) headers["If-Modified-Since"] = o.known.lastModified;
  const r = await officialGet(address, { ...o, headers });
  if (r.status === 304) return null;
  const type = (r.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(), generic = ["application/octet-stream", "binary/octet-stream", "application/force-download"].includes(type);
  if (!["application/pdf", "application/x-pdf"].includes(type) && !generic) throw new OfficialFetchError("wrong_type", { type: type || "none" });
  if (r.body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new OfficialFetchError("not_pdf", { bytes: r.body.length });
  return { body: r.body, url: r.url, hops: r.hops, etag: r.headers.etag || null, lastModified: r.headers["last-modified"] || null, genericType: generic };
}
