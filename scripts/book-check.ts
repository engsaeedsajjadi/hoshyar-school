/**
 * Shows what the system reads from a textbook PDF, without a database and
 * without storing anything:
 *   npm run books:check -- "D:\\path\\book.pdf" math|arabic|english [1405-1406]
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { printingOf } from "../src/domain/book-identity";
import { buildOutline, chunkBook, identityIssues, outlineIssues, readToc, type BookPage } from "../src/domain/book-outline";
import { detectPageOffset, textQuality } from "../src/domain/book-text";
import { extractPdfText } from "../src/server/documents";

const [file, subject, year = "1405-1406"] = process.argv.slice(2);
if (!file || !["math", "arabic", "english"].includes(subject)) { console.error('npm run books:check -- "book.pdf" math|arabic|english [1405-1406]'); process.exit(2); }
async function main() {
  const body = readFileSync(file), t = Date.now(), list = await extractPdfText(body), lang = subject === "english" ? "en" : subject === "arabic" ? "ar" : "fa";
  const o = detectPageOffset(list), bad = list.map((p) => ({ p: p.page, q: textQuality(p.text, lang) })).filter((x) => !x.q.ok), offset = o.confident ? o.offset : 0;
  const pages: BookPage[] = list.map((p) => ({ page: p.page + offset, pdfPage: p.page, text: p.text, lines: p.lines })), toc = readToc(pages, Math.max(...pages.map((p) => p.page))), chapters = buildOutline(pages, toc.entries), who = identityIssues(pages, { academicYear: year, grade: 7, subject: subject as "math" });
  const contents = pages.filter((p) => toc.pdfPages.includes(p.pdfPage)).map((p) => p.text).join("\n");
  console.log(JSON.stringify({
    sha256: createHash("sha256").update(body).digest("hex"), bytes: body.length, seconds: (Date.now() - t) / 1000, pages: list.length, printedOffset: offset, printedNumbersFound: `${o.votes} of ${o.pagesWithNumbers}`, sure: o.confident,
    unreadablePages: bad.map((b) => `${b.p}:${b.q.reason}`).join(" "), ...who.evidence, edition: printingOf(list.slice(0, 6).map((p) => p.text).join("\n")), contentsPages: toc.pdfPages, contentsEntries: toc.entries.length, passages: chunkBook(pages, chapters).length,
  }, null, 1));
  for (const c of chapters) { console.log(`\n${c.number}. ${c.title}  [${c.pageStart}-${c.pageEnd}] ${c.origin}${c.confirmed ? "" : "  ?"}`); for (const s of c.sections) console.log(`   ${s.pageStart}  ${s.title}${s.confirmed ? "" : "  ?"}`); }
  console.log(); for (const i of [...who.issues, ...outlineIssues(chapters, pages, contents)]) console.log(`${i.level === "block" ? "BLOCK" : "check"}: ${i.message}`);
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
