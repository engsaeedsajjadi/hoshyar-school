/** TEST STAND-IN for the official book site: an HTTPS server on this machine with invented pages and synthetic books. It copies nothing from the real site. */
import { createServer } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { testBook } from "./books";
import type { Cert } from "./certs";

type Route = { status?: number; type?: string; body?: string | Uint8Array; headers?: Record<string, string>; /** the connection breaks after this many bytes */ cutAt?: number };
export type SiteControl = { routes: Record<string, Route>; fail: number };
const page = (title: string, body: string) => `<!doctype html><html lang="fa" dir="rtl"><head><title>${title} | سایت آزمایشی</title></head><body><h1>${title}</h1>${body}</body></html>`;
export const bookPage = (o: { title: string; year?: string; code?: string; links: string }) => page(o.title, `<dl><dt>سال تحصیلی:</dt><dd>${o.year ?? "1405-1406"}</dd><dt>کد کتاب:</dt><dd>${o.code ?? "999"}</dd><dt>ناشر:</dt><dd>ناشر آزمایشی</dd><dt>نوبت چاپ:</dt><dd>چاپ اول</dd></dl>${o.links}`);
/** A small catalog: three books of grade 7 for 1405-1406, last year's edition, another grade, a workbook, and a trap link to another site */
export function defaultRoutes(): Record<string, Route> {
  const html = (body: string): Route => ({ type: "text/html; charset=utf-8", body }), file = (body: Uint8Array): Route => ({ type: "application/pdf", body, headers: { ETag: `"${body.length}"` } });
  return {
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /private/\n" },
    "/": html(page("صفحه اول", `<a href="/advanced-search2">جستجوی کتاب های درسی</a><a href="/private/list">پایه هفتم محرمانه</a><a href="https://elsewhere.example/p7">کتاب های پایه هفتم در سایت دیگر</a>`)),
    "/advanced-search2": html(page("کتاب های درسی", `<a href="/list/7">پایه هفتم سال 1405-1406</a><a href="/list/8">پایه هشتم</a>`)),
    "/list/7": html(page("پایه هفتم", `<ul><li><a href="/books/1">ریاضی پایه هفتم</a></li><li><a href="/books/2">عربی پایه هفتم</a></li><li><a href="/books/3">انگلیسی پایه هفتم</a></li><li><a href="/books/4">کتاب کار انگلیسی پایه هفتم</a></li><li><a href="/books/5">ریاضی پایه هفتم 1404-1405</a></li></ul>`)),
    "/books/1": html(bookPage({ title: "ریاضی پایه هفتم", links: `<a href="/files/math.pdf">دانلود فایل PDF</a>` })),
    "/books/2": html(bookPage({ title: "عربی پایه هفتم", links: `<a href="/files/arabic-part1.pdf">بخش اول</a><a href="/files/arabic.pdf">کل کتاب</a>` })),
    "/books/3": html(bookPage({ title: "انگلیسی پایه هفتم", links: `<a href="/go/english.pdf">دانلود فایل PDF</a>` })),
    "/books/4": html(bookPage({ title: "کتاب کار انگلیسی پایه هفتم", links: `<a href="/files/work.pdf">دانلود فایل PDF</a>` })),
    "/files/math.pdf": file(testBook({ subject: "math" })), "/files/arabic.pdf": file(testBook({ subject: "arabic" })), "/files/arabic-part1.pdf": file(testBook({ subject: "arabic" })),
    "/go/english.pdf": { status: 302, headers: { Location: "https://files.booksite.example/english.pdf" } }, "/english.pdf": file(testBook({ subject: "english" })),
  };
}
export async function startBookSite(cert: Cert, port = 0) {
  let control: SiteControl = { routes: defaultRoutes(), fail: 0 }, log: { host: string; path: string; headers: IncomingMessage["headers"] }[] = [];
  const read = (req: IncomingMessage) => new Promise<string>((r) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => r(b)); });
  const server = createServer(cert, async (req: IncomingMessage, res: ServerResponse) => {
    const path = req.url ?? "/";
    if (path === "/__routes") { const o = JSON.parse(await read(req)) as { set?: Record<string, Route & { base64?: string }>; reset?: boolean; fail?: number }; if (o.reset) control = { routes: defaultRoutes(), fail: 0 }; for (const [k, v] of Object.entries(o.set ?? {})) control.routes[k] = v.base64 ? { ...v, body: Buffer.from(v.base64, "base64") } : v; if (o.fail !== undefined) control.fail = o.fail; log = []; res.end("ok"); return; }
    if (path === "/__log") { res.end(JSON.stringify(log)); return; }
    log.push({ host: req.headers.host ?? "", path, headers: req.headers });
    if (control.fail > 0) { control.fail--; res.writeHead(503).end("busy"); return; }
    const r = control.routes[path];
    if (!r) { res.writeHead(404, { "Content-Type": "text/html" }).end("not found"); return; }
    const tag = r.headers?.ETag;
    if (tag && req.headers["if-none-match"] === tag) { res.writeHead(304, { ETag: tag }).end(); return; }
    const body = Buffer.from(r.body ?? "");
    res.writeHead(r.status ?? 200, { "Content-Type": r.type ?? "text/plain", "Content-Length": body.length, ...r.headers });
    if (r.cutAt !== undefined) { res.write(body.subarray(0, r.cutAt)); setTimeout(() => res.destroy(), 30); return; }
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return { port: (server.address() as { port: number }).port, get log() { return log; }, get control() { return control; }, reset() { control = { routes: defaultRoutes(), fail: 0 }; log = []; }, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
