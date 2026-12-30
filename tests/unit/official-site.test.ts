/** The client of the official site, against a local HTTPS stand-in with real certificate checks. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OfficialTextbookSourceAdapter, readBook, wholeBook } from "@/server/textbooks/catalog";
import { checkAddress, downloadBook, isPublicAddress, OFFICIAL_HOSTS, officialGet, OfficialFetchError, parseRobots, type OfficialRequest } from "@/server/textbooks/official-http";
import { bookPage, startBookSite } from "../support/book-site";
import { testAuthority } from "../support/certs";

const HOST = "chap.sch.ir", FILES = "files.booksite.example";
let ca: string, site: Awaited<ReturnType<typeof startBookSite>>, bad: Record<string, Awaited<ReturnType<typeof startBookSite>>>, other: ReturnType<typeof testAuthority>;
const req = (o: Partial<OfficialRequest> = {}): OfficialRequest => ({ hosts: new Set(OFFICIAL_HOSTS), maxBytes: 5_000_000, timeoutMs: 4000, dial: { port: site.port, ca }, ...o });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof OfficialFetchError ? e.code : `other: ${e.message}`));
beforeAll(async () => {
  const a = testAuthority(); other = testAuthority(); ca = a.ca;
  site = await startBookSite(a.issue([HOST, `www.${HOST}`, FILES]));
  bad = { expired: await startBookSite(a.issue([HOST], -10, -1)), name: await startBookSite(a.issue(["*.other.example", "other.example"])), stranger: await startBookSite(other.issue([HOST])) };
}, 30_000);
afterAll(async () => { for (const s of [site, ...Object.values(bad)]) await s.close(); });
beforeEach(() => site.reset());

describe("addresses", () => {
  it("only https on the official hosts", () => { const f = (u: string) => { try { return checkAddress(u, new Set(OFFICIAL_HOSTS)).hostname; } catch (e) { return (e as OfficialFetchError).code; } }; expect(f("https://chap.sch.ir/a")).toBe(HOST); expect(f("http://chap.sch.ir/a")).toBe("not_https"); for (const u of ["https://chap.sch.ir.evil.example/", "https://evil.example/chap.sch.ir", "https://user:pw@chap.sch.ir/", "https://chap.sch.ir:8443/", "https://127.0.0.1/", "نشانی"]) expect(f(u)).toBe("host_not_allowed"); });
  it("knows private and special networks, also inside IPv6", () => { for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.20.1.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fc00::1", "fe80::1", "::ffff:10.0.0.1", "2002:0a00:0001::", "64:ff9b::a00:1"]) expect(isPublicAddress(ip), ip).toBe(false); for (const ip of ["109.230.242.121", "8.8.8.8", "2a00:1450:4001::1"]) expect(isPublicAddress(ip), ip).toBe(true); });
  it("a name that leads to a private address is refused, even as one of several", async () => { const r = (list: string[]) => code(officialGet(`https://${HOST}/`, req({ dial: null, resolve: async () => list.map((address) => ({ address, family: 4 })) }))); expect(await r(["10.1.2.3"])).toBe("private_address"); expect(await r(["8.8.8.8", "127.0.0.1"])).toBe("private_address"); expect(await r([])).toBe("dns_failed"); });
  it("a failing name service is told apart from a missing name", async () => { const r = (c: string) => code(officialGet(`https://${HOST}/`, req({ dial: null, resolve: async () => { throw Object.assign(new Error("x"), { code: c }); } }))); expect(await r("ENOTFOUND")).toBe("dns_failed"); expect(await r("EAI_AGAIN")).toBe("dns_temporary"); });
});
describe("certificate", () => {
  const to = (n: string) => officialGet(`https://${HOST}/`, req({ dial: { port: bad[n].port, ca } }));
  it("expired: refused with that reason, and not retried", async () => { await to("expired").then(() => expect.unreachable(), (e: OfficialFetchError) => { expect(e.code).toBe("tls_expired"); expect(e.temporary).toBe(false); }); });
  it("for another name: refused, and the names on it are reported", async () => { await to("name").then(() => expect.unreachable(), (e: OfficialFetchError) => { expect(e.code).toBe("tls_wrong_name"); expect(e.detail.names).toContain("other.example"); }); });
  it("from an unknown authority: refused", async () => { expect(await code(to("stranger"))).toBe("tls_untrusted"); });
  it("nothing was sent to a site with a bad certificate", () => { expect(Object.values(bad).flatMap((s) => s.log)).toEqual([]); });
});
describe("answers of the site", () => {
  const set = (path: string, r: object) => { site.control.routes[path] = r as never; };
  it("a redirect goes on only to an approved host", async () => { expect(await code(downloadBook(`https://${HOST}/go/english.pdf`, req()))).toBe("redirect_blocked"); const f = await downloadBook(`https://${HOST}/go/english.pdf`, req({ hosts: new Set([...OFFICIAL_HOSTS, FILES]) })); expect(f!.url).toBe(`https://${FILES}/english.pdf`); expect(f!.hops).toHaveLength(2); });
  it("a redirect to http, to an inner address or in a circle is refused", async () => { set("/a", { status: 302, headers: { Location: `http://${HOST}/files/math.pdf` } }); set("/b", { status: 302, headers: { Location: "https://169.254.169.254/latest" } }); set("/c", { status: 302, headers: { Location: "/c" } }); expect(await code(officialGet(`https://${HOST}/a`, req()))).toBe("redirect_insecure"); expect(await code(officialGet(`https://${HOST}/b`, req()))).toBe("redirect_blocked"); expect(await code(officialGet(`https://${HOST}/c`, req()))).toBe("too_many_redirects"); });
  it("a real PDF arrives whole", async () => { const f = await downloadBook(`https://${HOST}/files/math.pdf`, req()); expect(f!.body.subarray(0, 5).toString()).toBe("%PDF-"); expect(f!.etag).toBeTruthy(); });
  it("a page instead of a PDF, and a fake PDF, are refused", async () => { set("/x.pdf", { type: "text/html", body: "<h1>ورود</h1>" }); set("/y.pdf", { type: "application/pdf", body: "MZ not a pdf" }); expect(await code(downloadBook(`https://${HOST}/x.pdf`, req()))).toBe("wrong_type"); expect(await code(downloadBook(`https://${HOST}/y.pdf`, req()))).toBe("not_pdf"); });
  it("too large is refused by the announced and by the real size", async () => { expect(await code(downloadBook(`https://${HOST}/files/math.pdf`, req({ maxBytes: 500 })))).toBe("too_large"); });
  it("a broken transfer is not a download, and may be tried again", async () => { set("/cut.pdf", { type: "application/pdf", body: "%PDF-1.4 ".padEnd(5000, "x"), cutAt: 900 }); await downloadBook(`https://${HOST}/cut.pdf`, req()).then(() => expect.unreachable(), (e: OfficialFetchError) => { expect(e.code).toBe("incomplete"); expect(e.temporary).toBe(true); }); });
  it("a site that does not answer runs into the time limit", async () => { expect(await code(officialGet(`https://${HOST}/`, req({ timeoutMs: 1 })))).toBe("timeout"); });
  it("a human check or a closed door stops the work; it is never worked around", async () => { set("/h", { status: 403, type: "text/html", body: "<div class='g-recaptcha'>captcha</div>" }); set("/d", { status: 403, type: "text/html", body: "no" }); expect(await code(officialGet(`https://${HOST}/h`, req()))).toBe("human_check"); expect(await code(officialGet(`https://${HOST}/d`, req()))).toBe("access_restricted"); });
  it("a busy or failing server is a temporary problem", async () => { set("/s", { status: 503 }); set("/r", { status: 429, headers: { "Retry-After": "120" } }); const e = await officialGet(`https://${HOST}/r`, req()).catch((x) => x as OfficialFetchError) as OfficialFetchError; expect([e.code, e.temporary, e.detail.retryAfter]).toEqual(["busy", true, 120]); expect(await code(officialGet(`https://${HOST}/s`, req()))).toBe("server_error"); });
  it("an unchanged file is not sent again", async () => { const f = await downloadBook(`https://${HOST}/files/math.pdf`, req()); expect(await downloadBook(`https://${HOST}/files/math.pdf`, req({ known: { etag: f!.etag, lastModified: null } } as never))).toBeNull(); });
  it("follows robots.txt, with the longest rule winning", async () => { const r = parseRobots("User-agent: *\nDisallow: /files/\nAllow: /files/open/\nCrawl-delay: 2\n\nUser-agent: other\nDisallow: /"); expect([r.allows("/files/a.pdf"), r.allows("/files/open/a.pdf"), r.allows("/"), r.delayMs]).toEqual([false, true, true, 2000]); expect(await code(downloadBook(`https://${HOST}/private/a.pdf`, req()))).toBe("robots_disallowed"); });
});
describe("catalog", () => {
  it("finds the three books of the grade with year, code and the real download address", async () => {
    const d = await new OfficialTextbookSourceAdapter(HOST, 0).discover({ grade: 7, academicYear: "1405-1406" }, { request: req() }), books = d.books.filter((b) => b.kind === "student_book" && b.academicYear === "1405-1406");
    expect(books.map((b) => b.subject).sort()).toEqual(["arabic", "english", "math"]);
    expect(books.find((b) => b.subject === "math")).toMatchObject({ grade: 7, bookCode: "999", publisher: "ناشر آزمایشی", pageUrl: `https://${HOST}/books/1`, downloads: [{ url: `https://${HOST}/files/math.pdf` }] });
    expect(d.books.some((b) => b.kind === "workbook")).toBe(true);
    // It neither opened the forbidden part, nor the other grade, nor the other site.
    expect(site.log.map((l) => l.path).filter((p) => /private|list\/8|elsewhere/.test(p))).toEqual([]); expect(new Set(site.log.map((l) => l.host))).toEqual(new Set([HOST]));
  });
  it("what a page does not say stays unknown", () => { const b = readBook(bookPage({ title: "ریاضی پایه هفتم", year: "", code: "", links: "" }), `https://${HOST}/books/9`); expect(b).toMatchObject({ subject: "math", grade: 7, academicYear: null, bookCode: null, downloads: [] }); expect(readBook("<h1>درباره ما</h1>", `https://${HOST}/about`)).toBeNull(); });
  it("several files without a clear whole book need a person", () => { expect(wholeBook([{ url: "a", label: "بخش اول" }, { url: "b", label: "کل کتاب" }])?.url).toBe("b"); expect(wholeBook([{ url: "a", label: "بخش اول" }, { url: "b", label: "بخش دوم" }])).toBeNull(); });
});
