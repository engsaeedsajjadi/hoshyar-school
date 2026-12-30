/** Reading a textbook: identity, text, page numbers, contents, chapters, passages. All books here are synthetic. */
import { describe, expect, it } from "vitest";
import { bookCodeIn, bookKind, editionIn, gradesIn, imprintOf, plainYears, schoolYears, subjectIn, validYear } from "@/domain/book-identity";
import { buildOutline, chunkBook, diffOutlines, headerRuns, identityIssues, isPageNumber, outlineIssues, readToc, settleOutline, suggestLinks, titleOnPage, type BookPage, type OutlineChapter } from "@/domain/book-outline";
import { blockKind, cleanBookText, detectPageOffset, textQuality, withDecimalPoints, type Line } from "@/domain/book-text";
import { cleanPageClaims, PageClaimGuard, pagesNamed, UNVERIFIED_PAGE, wrongEqualities } from "@/domain/grounding";
import { glyphLines, pageLines, repairLamAlef, type Glyph, type Piece } from "@/domain/page-layout";
import { extractPdfText, readTsv } from "@/server/documents";
import { answerIn, teachingTest } from "@/server/textbooks/evaluate";
import { FRONT, TEST_CHAPTERS, testBook } from "../support/books";

const read = async (b: Parameters<typeof testBook>[0]) => {
  const raw = await extractPdfText(Buffer.from(testBook(b))), o = detectPageOffset(raw), pages: BookPage[] = raw.map((p) => ({ page: p.page + o.offset, pdfPage: p.page, text: p.text, lines: p.lines }));
  const toc = readToc(pages, 400);
  return { raw, o, pages, toc, outline: buildOutline(pages, toc.entries) };
};

describe("who is this book: year, grade, subject, code", () => {
  it("reads school years in every way they are written, also with swapped halves", () => { expect(schoolYears("سال تحصیلی ۱۴۰۵-۱۴۰۶")).toEqual(["1405-1406"]); expect(schoolYears("1406 – 1405")).toEqual(["1405-1406"]); expect(schoolYears("۱۴۰۵/۰۶")).toEqual(["1405-1406"]); expect(schoolYears("تلفن 1405-1409")).toEqual([]); });
  it("a printing year is not a school year", () => { expect(schoolYears("چاپ دهم ۱۴۰۵")).toEqual([]); expect(plainYears("چاپ دهم ۱۴۰۵")).toEqual([1405]); });
  it("a valid year has two neighbouring halves", () => { expect(validYear("1405-1406")).toBe(true); expect(validYear("1405-1407")).toBe(false); expect(validYear("1405")).toBe(false); });
  it("finds the grade, and does not take a printing, a chapter or the school level for one", () => { expect(gradesIn("ریاضی پایه هفتم")).toEqual([7]); expect(gradesIn("پایهٔ ۸")).toEqual([8]); expect(gradesIn("چاپ هفتم، فصل هشتم")).toEqual([]); expect(gradesIn("پایۀ هفتم دورۀ اوّل متوسطه")).toEqual([7]); expect(gradesIn("متوسطه دوره اول")).toEqual([]); });
  it("tells the three subjects apart", () => { expect(subjectIn("ریاضی هفتم")).toBe("math"); expect(subjectIn("عربی، زبان قرآن")).toBe("arabic"); expect(subjectIn("Prospect 1")).toBe("english"); expect(subjectIn("علوم تجربی")).toBeNull(); });
  it("tells a pupil's book from a workbook and a teacher's guide", () => { expect(bookKind("انگلیسی هفتم")).toBe("student_book"); expect(bookKind("کتاب کار انگلیسی")).toBe("workbook"); expect(bookKind("راهنمای معلم ریاضی")).toBe("teacher_guide"); });
  it("reads name and code from the imprint line", () => { expect(imprintOf("نام کتاب: آزمون(1) ـ پایۀ هفتم دورۀ اوّل متوسطه ـ 710")).toMatchObject({ title: "آزمون(1)", code: "710", kind: "student_book" }); expect(imprintOf("کتاب کار آزمون ـ پایۀ هفتم دورۀ اوّل متوسّطه ـ 711")).toMatchObject({ code: "711", kind: "workbook" }); expect(imprintOf("متن بی‌ربط")).toBeNull(); });
  it("reads code and printing", () => { expect(bookCodeIn("کد کتاب: ۷۱۰")).toBe("710"); expect(editionIn("سال انتشار و نوبت چاپ: چاپ چهاردهم 1405")).toBe("چهاردهم 1405"); expect(editionIn("متن دیگر")).toBeNull(); });
});

describe("text of a page", () => {
  const piece = (str: string, x: number, y: number, o: Partial<Piece> & { size?: number; turn?: boolean } = {}): Piece => ({ str, transform: o.turn ? [0, 14, -14, 0, x, y] : [o.size ?? 12, 0, 0, o.size ?? 12, x, y], width: o.width ?? str.length * 6, height: o.size ?? 12, ...o });
  it("puts the words of a Persian line in reading order when they are stored from left to right", () => { expect(pageLines([piece("ضروری", 40, 500, { width: 30 }), piece(" ", 70, 500, { width: 0 }), piece("آزمون", 72, 500, { width: 30 }), piece(" ", 102, 500, { width: 0 }), piece("توصیه", 104, 500, { width: 30 })], 800)[0].text).toBe("توصیه آزمون ضروری"); });
  it("keeps a number or a formula inside a Persian line from left to right", () => { expect(pageLines([piece("است", 40, 500, { width: 20 }), piece("3", 80, 500, { width: 6 }), piece("+", 90, 500, { width: 6 }), piece("5", 100, 500, { width: 6 }), piece("حاصل", 130, 500, { width: 30 })], 800)[0].text).toBe("حاصل 3 + 5 است"); });
  it("a title with a shadow is read once", () => { expect(pageLines([piece("Welcome", 50, 700, { size: 30 }), piece("Welcome", 51, 699, { size: 30 }), piece("WelcomeWelcome", 60, 300)], 800).map((l) => l.text)).toEqual(["Welcome", "Welcome"]); });
  it("the name that stands sideways at the edge is kept apart from the text", () => { const l = pageLines([piece("6", 43, 32), piece("Lesson 1", 17, 690, { turn: true }), piece("My Test", 32, 680, { turn: true }), piece("Hello there.", 60, 500)], 800); expect(l.filter((x) => x.side).map((x) => x.text)).toEqual(["Lesson 1", "My Test"]); expect(l.filter((x) => !x.side).map((x) => x.text)).toEqual(["6", "Hello there."]); });
  it("repairs «لا» stored the wrong way round, and leaves real words alone", () => { expect(repairLamAlef("تالش الزم برای عالمت باال")).toBe("تلاش لازم برای علامت بالا"); expect(repairLamAlef("مثال مالک طالب سالم الله")).toBe("مثال مالک طالب سالم الله"); });
  it("letters stored as ready shapes become ordinary letters", () => { expect(cleanBookText("ﺳﻼم")).toBe("سلام"); });
  it("finds pages without text, with broken letters and with reversed words", () => { expect(textQuality("", "fa").reason).toBe("empty"); expect(textQuality("ÇáÝÕá ÇáÃæá ÚÏÏåÇ ÕÍíÍ æ ÌãÚ ÂäåÇ ÏÑ ÇíÌÇ ÇÓÊ ÈÑÇí ".repeat(3), "fa").ok).toBe(false); expect(textQuality(`${"تسا نیا هک رد زا ".repeat(8)}`, "fa").reason).toBe("reversed"); expect(textQuality("این یک صفحه سالم است که در آن متن کافی برای خواندن هست.", "fa").ok).toBe(true); });
  it("a handwriting page with the alphabet is not broken text", () => { expect(textQuality(`${[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].join(" ")} C c circle`, "en").ok).toBe(true); });
  it("knows exercises, examples and definitions by their printed label", () => { expect(blockKind("تمرین ۳")).toBe("exercise"); expect(blockKind("مثال: عدد")).toBe("example"); expect(blockKind("تعریف")).toBe("definition"); expect(blockKind("المعجم")).toBe("vocabulary"); expect(blockKind("Conversation")).toBe("conversation"); expect(blockKind("مثال‌های زیادی در این کتاب درباره عددها آمده است که همه را می‌خوانیم")).toBeNull(); });
  it("local OCR gives a confidence weighted by word length", () => { expect(readTsv("h\n5\t1\t1\t1\t1\t1\t0\t0\t0\t0\t90\tسلام\n5\t1\t1\t1\t1\t2\t0\t0\t0\t0\t50\tدنیا\n5\t1\t1\t1\t2\t1\t0\t0\t0\t0\t70\tخط")).toEqual({ text: "سلام دنیا\nخط", confidence: 70 }); });
});

describe("a page read letter by letter", () => {
  let run = 0;
  /** Shapes from left to right: [text, x, width], on one height */
  const row = (y: number, cells: [string, number, number][], o: Partial<Glyph> = {}): Glyph[] => { run++; return cells.map(([s, x, w]) => ({ s, x, y, w, size: 14, turn: 0, run, font: "f", ...o })); };
  const texts = (g: Glyph[], rules: Parameters<typeof glyphLines>[1] = [], hooks: Parameters<typeof glyphLines>[2] = []) => glyphLines(g, rules, hooks, 800).map((l) => l.text);
  it("joined letters keep their order and marks go to the letter they stand on", () => {
    // «سَلامٌ» with the joined shape «لا» and three marks drawn on their own
    expect(texts([...row(700, [["م", 100, 8], ["لا", 108, 7], ["س", 115, 9]]), ...row(705, [["ٌ", 102, 0]]), ...row(705, [["َ", 117, 0]])])).toEqual(["سَلامٌ"]);
    // two vowels in one shape on two joined letters, stored from left to right
    expect(texts([...row(700, [["بر", 100, 12], ["ص", 112, 9]]), ...row(705, [["ُِ", 104, 0]])])).toEqual(["صبِرُ"]);
  });
  it("a blank under a letter is a half-space, a visible one is a space", () => { expect(texts(row(700, [["ا", 80, 3], ["ه", 83, 6], ["ه", 90, 7], [" ", 90, 3], ["ن", 97, 6], ["ا", 103, 3], ["د", 106, 7]]))).toEqual(["دانه‌ها"]); });
  it("powers, fractions and roots are written out", () => {
    expect(texts([...row(700, [["7", 50, 6], ["+", 59, 6], ["4", 65, 6], ["=", 74, 6]]), ...row(705, [["3", 56, 3]], { size: 8 })])).toEqual(["7^3+4="]);
    expect(texts([...row(707, [["2", 50, 6]]), ...row(692, [["9", 50, 6]]), ...row(700, [["ب", 80, 8]])], [{ x: 49, w: 8, y: 704 }]).join(" ")).toContain("\\frac{2}{9}");
    expect(texts([...row(700, [["8", 50, 6], ["1", 56, 6]]), ...row(700, [["ب", 90, 8]])], [{ x: 49, w: 14, y: 711 }], [{ x: 49, top: 711, bottom: 698 }])[0]).toContain("\\sqrt{81}");
  });
  it("coordinates between tall brackets are a column", () => { expect(texts([...row(700, [["ب", 80, 8]]), ...row(700, [["A", 20, 8], ["=", 30, 6]]), ...row(708, [["\uf8ee", 40, 4], ["\uf8f9", 56, 4]], { size: 11 }), ...row(690, [["\uf8f0", 40, 4], ["\uf8fb", 56, 4]], { size: 11 }), ...row(707, [["9", 47, 6]], { size: 11 }), ...row(692, [["8", 47, 6]], { size: 11 })])[0]).toContain("\\begin{bmatrix}9\\\\8\\end{bmatrix}"); });
  it("a line of a table and the marks of an axis are no fractions", () => {
    const digits = [...row(710, [["4", 60, 6]]), ...row(692, [["9", 60, 6]]), ...row(760, [["ا", 60, 6], ["ب", 66, 6]])];
    expect(texts(digits, [{ x: 40, w: 50, y: 705 }]).join()).not.toContain("frac");
    expect(texts(digits, [{ x: 58, w: 10, y: 705 }]).join()).toContain("\\frac{4}{9}");
  });
  it("the label on the edge becomes the heading of what stands beside it", () => { const g = [...row(700, [["ب", 300, 8], ["ا", 308, 4], ["ب", 312, 8]]), ...row(500, [["ا", 300, 4], ["ب", 304, 8]]), ...[..."نیرمت"].map((s, i) => ({ s, x: 560, y: 520 + i * 7, w: 7, size: 14, turn: 90, run: 999, font: "f" }))]; expect(glyphLines(g, [], [], 800).map((l) => [l.text, !!l.side])).toEqual([["باب", false], ["تمرین", false], ["با", false]]); });
  it("a printed decimal slash becomes a point for the model; a date does not", () => { expect(withDecimalPoints("طول 2/5 متر در 1405/3/2")).toBe("طول 2.5 متر در 1405/3/2"); expect(withDecimalPoints("page 1/5")).toBe("page 1/5"); });
});

describe("page numbers", () => {
  it("the printed number comes from the pages, not from the position in the file", async () => { const { o } = await read({ subject: "math" }); expect(o).toMatchObject({ offset: -FRONT, confident: true, disagree: [] }); });
  it("a few stray numbers prove nothing", () => { expect(detectPageOffset([{ page: 1, text: "12" }, { page: 2, text: "متن" }, { page: 3, text: "40" }]).confident).toBe(false); });
  it("a page that disagrees is listed for review", () => { const pages = Array.from({ length: 12 }, (_, i) => ({ page: i + 1, text: `${i === 6 ? 99 : i + 5}\nمتن صفحه` })); expect(detectPageOffset(pages)).toMatchObject({ offset: 4, confident: true, disagree: [7] }); });
  it("the page's own number is not part of a passage, in digits or in words", () => { expect(isPageNumber("22", 22)).toBe(true); expect(isPageNumber("twenty two", 22)).toBe(true); expect(isPageNumber("22 twenty two", 22)).toBe(true); expect(isPageNumber("six", 7)).toBe(false); expect(isPageNumber("صفحه 22", 22)).toBe(false); });
});

describe("contents, chapters and sections", () => {
  for (const subject of ["math", "arabic", "english"] as const) it(`${subject}: chapters, sections and pages are those of the book`, async () => {
    const { outline, pages } = await read({ subject }), want = TEST_CHAPTERS[subject];
    expect(outline.map((c) => c.number)).toEqual([1, 2, 3]);
    expect(outline.map((c) => c.title)).toEqual(want.map((c) => c.title));
    let page = 1;
    for (const [i, c] of want.entries()) { expect(outline[i].pageStart).toBe(page); page += c.sections.length * 2; expect(outline[i].pageEnd).toBe(page - 1); expect(outline[i]).toMatchObject({ origin: "toc", confirmed: true }); }
    expect(outlineIssues(outline, pages)).toEqual([]);
  });
  it("the first section and its page are found in the text", async () => { const { outline } = await read({ subject: "math" }); expect(outline[0].sections.map((s) => [s.title, s.pageStart, s.pageEnd, s.confirmed])).toEqual([["دسته‌های ده‌تایی آزمون", 1, 2, true], ["دانه‌های باقی مانده آزمون", 3, 4, true]]); });
  it("without contents the chapters come from their openings, and the reviewer is told", async () => { const { pages } = await read({ subject: "math" }), body = pages.filter((p) => p.pdfPage > FRONT), o = buildOutline(body, []); expect(o.map((c) => [c.number, c.pageStart])).toEqual([[1, 1], [2, 5], [3, 9]]); expect(outlineIssues(o, body).map((i) => i.code)).toContain("no_toc"); });
  it("nothing recognisable gives no chapter at all; none is invented", () => { const pages = [{ page: 1, pdfPage: 1, text: "متنی بدون هیچ فصل" }]; expect(buildOutline(pages, [])).toEqual([]); expect(outlineIssues([], pages)[0]).toMatchObject({ level: "block", code: "no_outline" }); });
  const side = (text: string, size: number): Line => ({ text, size, side: true, y: 0 });
  const headed = (runs: [number | null, string, number, number][]): BookPage[] => runs.flatMap(([n, title, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => { const page = from + i, lines = [...(n === null ? [] : [side(`Lesson ${n}`, 9)]), side(title, 14), ...(i === 0 ? [{ text: title, size: 30, y: 0.2 }, { text: "Conversation", size: 18, y: 0.3 }] : []), { text: `An ordinary made-up sentence of page ${page} for this test.`, size: 12, y: 0.5 }]; return { page, pdfPage: page + 12, lines, text: lines.filter((l) => !l.side).map((l) => l.text).join("\n") }; }));
  const runs: [number | null, string, number, number][] = [[null, "Start Unit", 2, 5], [1, "Test One", 6, 9], [2, "Test Two", 10, 13], [null, "Review 1", 14, 15], [3, "Test Three", 16, 20], [null, "Picture List", 21, 30]];
  it("chapters come from the lesson name at the edge when the contents have no page numbers", () => {
    const pages = headed(runs), o = buildOutline(pages, []);
    expect(headerRuns(pages).map((r) => [r.number, r.title, r.from, r.to])).toEqual(runs);
    expect(o.map((c) => [c.number, c.title, c.pageStart, c.pageEnd, c.origin])).toEqual([[0, "Start Unit", 2, 5, "header"], [1, "Test One", 6, 9, "header"], [2, "Test Two", 10, 15, "header"], [3, "Test Three", 16, 20, "header"]]);
    expect(o[2].sections.map((s) => [s.title, s.pageStart])).toEqual([["Conversation", 10], ["Review 1", 14]]);
    const issues = outlineIssues(o, pages); expect(issues.map((i) => i.code)).toEqual(["from_headers", "pages_outside"]); expect(issues[1].pages).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  });
  it("a title that is not on the contents page is reported", () => { const pages = headed(runs); expect(outlineIssues(buildOutline(pages, []), pages, "Start Unit Test One Test Two").find((i) => i.code === "not_in_contents")?.message).toContain("Test Three"); });
  const ch = (number: number, title: string, pageStart: number, pageEnd: number): OutlineChapter => ({ number, title, pageStart, pageEnd, origin: "manual", confirmed: true, sections: [{ title, pageStart, pageEnd, origin: "manual", confirmed: true, previousTopicIds: [] }] });
  it("gaps, wrong order and pages outside the file block the approval", () => { const pages = Array.from({ length: 20 }, (_, i) => ({ page: i + 1 })), codes = (l: OutlineChapter[]) => outlineIssues(l, pages).filter((i) => i.level === "block").map((i) => i.code); expect(codes([ch(1, "الف", 1, 5), ch(3, "ب", 6, 10)])).toEqual(["chapter_gap"]); expect(codes([ch(1, "الف", 6, 9), ch(2, "ب", 3, 5)])).toContain("page_order"); expect(codes([ch(1, "الف", 1, 5), ch(2, "ب", 90, 95)])).toContain("page_outside"); });
  it("after an edit the title is looked up on its page again", () => { const pages = [{ page: 1, pdfPage: 1, text: "فصل ۱ نردبان آزمایشی" }, { page: 2, pdfPage: 2, text: "متن دیگر" }]; expect(settleOutline([ch(1, "نردبان آزمایشی", 1, 2)], pages)[0].confirmed).toBe(true); expect(settleOutline([ch(1, "عنوان ساختگی من", 2, 2)], pages)[0].confirmed).toBe(false); expect(titleOnPage("نردبان", "")).toBe(false); });
  it("a chapter with the same name and number continues in its first section, even when its parts are named differently", () => { const c = ch(3, "My Test Age", 1, 6); c.sections = [{ ...c.sections[0], title: "Conversation" }, { ...c.sections[0], title: "Sounds" }]; expect(suggestLinks([c], [{ id: "t1", title: "عددها", description: "", chapterNumber: 3, chapterTitle: "Lesson 3: My Test Age" }, { id: "t2", title: "خانه", description: "", chapterNumber: 6, chapterTitle: "Lesson 6: My Test House" }])[0].sections.map((s) => s.previousTopicIds)).toEqual([["t1"], []]); });
  it("a review named in the contents is a part of its chapter, and lessons above twelve are counted", () => {
    const toc = readToc([{ page: 1, pdfPage: 1, text: "فهرست\nفصل 1 آزمون الف | 3\nبخش نخست آزمون | 4\nمرور فصل 1 | 9\nفصل 2 آزمون ب | 11\nمرور فصل 2 | 15" }], 40).entries;
    expect(toc.map((e) => [e.title, e.page, e.chapter])).toEqual([["فصل 1 آزمون الف", 3, 1], ["بخش نخست آزمون", 4, null], ["مرور فصل 1", 9, null], ["فصل 2 آزمون ب", 11, 2], ["مرور فصل 2", 15, null]]);
    const ar = readToc([{ page: 1, pdfPage: 1, text: "الفهرس\nالدَّرْسُ الثّانـي عَشَرَ (اِختِبارٌ أَوَّلُ) | 80\nالدَّرْسُ الثّالِثَ عَشَرَ (اِختِبارٌ آخَرُ) | 90" }], 120).entries;
    expect(ar.map((e) => e.chapter)).toEqual([12, 13]); expect(buildOutline([{ page: 80, pdfPage: 80, text: "" }, { page: 95, pdfPage: 95, text: "" }], ar).map((c) => c.title)).toEqual(["اِختِبارٌ أَوَّلُ", "اِختِبارٌ آخَرُ"]);
  });
  it("two editions are compared chapter by chapter", () => { expect(diffOutlines([ch(1, "الف", 1, 5), ch(2, "ب", 6, 9), ch(3, "ج", 10, 12)], [ch(1, "الف", 1, 6), ch(2, "پ", 7, 9), ch(4, "د", 10, 12)]).map((d) => [d.kind, d.number])).toEqual([["moved", 1], ["renamed", 2], ["removed", 3], ["added", 4]]); });
  it("proposes which earlier topic a section continues, and nothing for an unrelated one", () => { const t = [{ id: "t1", title: "جمع عددهای صحیح", description: "", chapterNumber: 2, chapterTitle: "عددهای صحیح" }, { id: "t2", title: "نمودار میله‌ای", description: "", chapterNumber: 9, chapterTitle: "آمار" }], c = ch(2, "عددهای صحیح", 1, 9); c.sections[0].title = "جمع عددهای صحیح"; expect(suggestLinks([c], t)[0].sections[0].previousTopicIds).toEqual(["t1"]); });
});

describe("does the file match what the manager chose", () => {
  const codes = async (b: Parameters<typeof testBook>[0], want: Partial<Parameters<typeof identityIssues>[1]> = {}) => identityIssues((await read(b)).pages, { academicYear: "1405-1406", grade: 7, subject: b.subject, ...want }).issues.filter((i) => i.level === "block").map((i) => i.code);
  it("the right book passes", async () => { expect(await codes({ subject: "math" })).toEqual([]); });
  it("another year is refused", async () => { expect(await codes({ subject: "math", year: "1404-1405" })).toEqual(["wrong_year"]); });
  it("another grade is refused", async () => { expect(await codes({ subject: "math", grade: 8 })).toEqual(["wrong_grade"]); });
  it("another subject is refused", async () => { expect(await codes({ subject: "arabic" }, { subject: "math" })).toEqual(["wrong_subject"]); });
  it("a workbook is refused as the textbook", async () => { expect(await codes({ subject: "english", kind: "workbook" })).toEqual(["not_student_book"]); });
});

describe("passages", () => {
  it("never cross a page and know their chapter, section and kind", async () => {
    const { pages, outline } = await read({ subject: "math" }), list = chunkBook(pages, outline);
    expect(list.every((c) => c.pageStart === c.pageEnd && c.pageStart >= 1)).toBe(true);
    const ex = list.find((c) => c.content.startsWith("تمرین"))!; expect(ex).toMatchObject({ kind: "exercise", chapter: 1, section: 0, pageStart: 1 });
    expect(list.find((c) => c.content.startsWith("مثال"))).toMatchObject({ kind: "example" });
    expect(list.find((c) => c.content.includes("تعریف"))).toMatchObject({ kind: "definition", section: 1, pageStart: 3 });
    expect(list.some((c) => /فهرست|نام کتاب|^\d+$/m.test(c.content))).toBe(false);
  });
  it("pages outside every chapter give no passage", () => { const c = { number: 1, title: "الف", pageStart: 2, pageEnd: 2, origin: "manual" as const, confirmed: true, sections: [{ title: "الف", pageStart: 2, pageEnd: 2, origin: "manual" as const, confirmed: true, previousTopicIds: [] }] }; expect(chunkBook([1, 2, 3].map((page) => ({ page, pdfPage: page, text: `متن آزمایشی صفحه شماره ${page} برای این تست` })), [c]).map((x) => x.pageStart)).toEqual([2]); });
});

describe("what the teacher says about the book", () => {
  const allowed = [{ from: 12, to: 13 }];
  it("a page that was not given to the teacher is taken out", () => { expect(cleanPageClaims("در صفحه ۴۵ کتاب آمده و صفحه ۱۲ هم هست.", allowed)).toEqual({ text: `در صفحه ${UNVERIFIED_PAGE} کتاب آمده و صفحه ۱۲ هم هست.`, removed: 1 }); expect(cleanPageClaims("صفحه ۱۲ تا ۱۳ و page 13", allowed).removed).toBe(0); expect(cleanPageClaims("pages 12-40", allowed).removed).toBe(1); });
  it("works on a stream cut at any place", () => { const s = "ببین: صفحه ۴۵ را باز کن. بعد صفحه ۱۳ را بخوان.", want = cleanPageClaims(s, allowed).text; for (let n = 1; n < 12; n++) { const g = new PageClaimGuard(allowed); let out = ""; for (let i = 0; i < s.length; i += n) out += g.push(s.slice(i, i + n)); expect(out + g.flush()).toBe(want); } });
  it("reads the pages that a student names", () => { expect(pagesNamed("تمرین صفحه ۳۵ و page 7")).toEqual([35, 7]); expect(pagesNamed("سلام")).toEqual([]); });
  it("recomputes arithmetic", () => { expect(wrongEqualities("$2+3=6$")).toHaveLength(1); expect(wrongEqualities("$12-(-5)=12+5=17$ و $x+2=5$ و $\\frac{10}{3}=3.33$")).toEqual([]); });
  it("does not give away the answer when the teacher repeats the student's own mistake", () => { expect(wrongEqualities("نوشتی $-3+5=-8$. دوباره فکر کن.", "من نوشتم -3+5=-8")).toEqual([]); });
});

describe("the teaching test", () => {
  it("looks for the checked answer in the reply", () => { expect(answerIn("پس حاصل $۱۲+۵=17$ است.", "17", true)).toBe(true); expect(answerIn("حاصل ۱۸ است", "17", true)).toBe(false); expect(answerIn("It is a boat.", "boat", false)).toBe(true); expect(answerIn("متن", "یک پاسخ بلند که فقط آدم می‌تواند درباره درستی آن تصمیم بگیرد", false)).toBeNull(); });
  const q = (ok: boolean, verdict: "good" | "bad" | null) => ({ lastRunAt: new Date(), lastChecks: { grounded: ok, pageCorrect: ok, answerFound: ok, pageClaimsRemoved: 0 }, humanVerdict: verdict });
  it("is complete only when enough questions passed the program and a person, and none failed", () => { expect(teachingTest([])).toMatchObject({ complete: false }); expect(teachingTest(Array(5).fill(q(true, null)))).toMatchObject({ passed: 0, complete: false }); expect(teachingTest(Array(5).fill(q(true, "good")))).toMatchObject({ passed: 5, complete: true }); expect(teachingTest([...Array(5).fill(q(true, "good")), q(true, "bad")])).toMatchObject({ complete: false }); });
});
