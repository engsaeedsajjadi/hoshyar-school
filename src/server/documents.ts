import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError } from "./errors";

export type PageText = { page: number; text: string };
const clean = (s: string) => s.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** Text of a PDF page by page, in pure JavaScript, so it also runs on serverless hosts. */
export async function extractPdfText(body: Buffer, maxPages = 600): Promise<PageText[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await openPdf(getDocumentProxy, body);
  if (pdf.numPages > 600) throw new AppError(422, "too_many_pages", "این فایل بیش از ۶۰۰ صفحه دارد.");
  const out: PageText[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
    const page = await pdf.getPage(n);
    const items = (await page.getTextContent()).items as { str?: string; hasEOL?: boolean }[];
    out.push({ page: n, text: clean(items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("")) });
    page.cleanup();
  }
  return out;
}
async function openPdf(open: typeof import("unpdf").getDocumentProxy, body: Buffer) {
  try { return await open(new Uint8Array(body), { isEvalSupported: false } as never); }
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
export async function ocr(image: Buffer, lang: "fas" | "ara" | "eng"): Promise<string> {
  const { writeFile, mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(`${tmpdir()}/ocr-`);
  try {
    await writeFile(`${dir}/p.jpg`, image);
    const { stdout } = await run("tesseract", [`${dir}/p.jpg`, "-", "-l", lang === "fas" ? "fas+eng" : `${lang}+fas`], { timeout: 120_000, maxBuffer: 10_000_000 });
    return clean(stdout);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
