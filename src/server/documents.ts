import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError } from "./errors";
import { pageGlyphs } from "./pdf-glyphs";
import { cleanBookText, type Line } from "@/domain/book-text";
import { glyphLines, linesText, mostlyRtl, pageLines, type Piece } from "@/domain/page-layout";

export type PageText = { page: number; text: string; /** lines with the height of their letters, for finding printed headings */ lines?: Line[] };
const clean = cleanBookText;

/** Text of a PDF page by page, in pure JavaScript, so it also runs on serverless hosts. */
export async function extractPdfText(body: Buffer, maxPages = 600): Promise<PageText[]> {
  const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
  const pdf = await openPdf(getDocumentProxy, body), { OPS } = (await getResolvedPDFJS()) as unknown as { OPS: Record<string, number> };
  if (pdf.numPages > 600) throw new AppError(422, "too_many_pages", "این فایل بیش از ۶۰۰ صفحه دارد.");
  const out: PageText[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
    const page = await pdf.getPage(n);
    const height = page.view[3] - page.view[1], drawn = await pageGlyphs(page as never, OPS).catch(() => null);
    const lines = drawn && mostlyRtl(drawn.glyphs) ? glyphLines(drawn.glyphs, drawn.rules, drawn.hooks, height) : pageLines((await page.getTextContent()).items.filter((i): i is Extract<typeof i, { str: string }> => "str" in i) as Piece[], height);
    out.push({ page: n, text: clean(linesText(lines)), lines });
    page.cleanup();
  }
  return out;
}
async function openPdf(open: typeof import("unpdf").getDocumentProxy, body: Buffer) {
  try { return await open(new Uint8Array(body), { isEvalSupported: false, /* only the text is read here; pictures would cost time and memory */ maxImageSize: 16, verbosity: 0 } as never); }
  catch { throw new AppError(422, "bad_pdf", "این PDF باز نمی‌شود. شاید رمز دارد یا خراب است."); }
}

/** One page as a JPEG, for reading scanned books. */
export async function renderPdfPage(body: Buffer, page: number): Promise<Buffer> {
  const { renderPageAsImage } = await import("unpdf");
  const png = await renderPageAsImage(new Uint8Array(body), page, { canvasImport: () => import("@napi-rs/canvas"), scale: 1.8 });
  const { default: sharp } = await import("sharp");
  return sharp(Buffer.from(png)).jpeg({ quality: 80 }).toBuffer();
}

export async function extractDocx(body: Buffer): Promise<PageText[]> {
  const mammoth = await import("mammoth");
  let text: string;
  try { text = (await mammoth.extractRawText({ buffer: body })).value; } catch { throw new AppError(422, "bad_docx", "این فایل Word باز نمی‌شود."); }
  return paginate(text);
}
/** Word and text files have no fixed pages; they are cut into numbered parts of about one page. */
export function paginate(text: string, size = 2500): PageText[] {
  const out: PageText[] = [];
  let cur = "";
  for (const p of clean(text).split(/\n\n+/)) {
    if (cur && cur.length + p.length > size) { out.push({ page: out.length + 1, text: cur }); cur = ""; }
    cur += (cur ? "\n\n" : "") + p;
  }
  if (cur) out.push({ page: out.length + 1, text: cur });
  return out;
}

let tesseract: Promise<boolean> | undefined;
const run = promisify(execFile);
/** Local OCR exists in the Docker image. Serverless hosts do not have it; there the page is read by the model or typed. */
export const hasTesseract = () => (tesseract ??= run("tesseract", ["--list-langs"]).then((r) => /fas/.test(r.stdout + r.stderr), () => false));
/** Text of a picture and how sure the reader is, 0 to 100, weighted by word length. */
export async function ocrPage(image: Buffer, lang: "fas" | "ara" | "eng"): Promise<{ text: string; confidence: number }> {
  const { writeFile, mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(`${tmpdir()}/ocr-`);
  try {
    await writeFile(`${dir}/p.jpg`, image);
    const { stdout } = await run("tesseract", [`${dir}/p.jpg`, "-", "-l", lang === "fas" ? "fas+eng" : `${lang}+fas`, "tsv"], { timeout: 120_000, maxBuffer: 20_000_000 });
    return readTsv(stdout);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
export const ocr = async (image: Buffer, lang: "fas" | "ara" | "eng") => (await ocrPage(image, lang)).text;
/** level, page, block, paragraph, line, word, left, top, width, height, confidence, text */
export function readTsv(tsv: string): { text: string; confidence: number } {
  let text = "", last = "", sum = 0, weight = 0;
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    const c = row.split("\t"), word = c.slice(11).join("\t").trim(), conf = Number(c[10]);
    if (c[0] !== "5" || !word) continue;
    const line = c.slice(1, 5).join("."), para = c.slice(1, 4).join(".");
    text += !last ? "" : line === last ? " " : last.startsWith(`${para}.`) ? "\n" : "\n\n";
    text += word; last = line;
    if (conf >= 0) { sum += conf * word.length; weight += word.length; }
  }
  return { text: clean(text), confidence: weight ? Math.round((sum / weight) * 10) / 10 : 0 };
}
export async function pdfPageCount(body: Buffer): Promise<number> {
  const { getDocumentProxy } = await import("unpdf");
  return (await openPdf(getDocumentProxy, body)).numPages;
}
