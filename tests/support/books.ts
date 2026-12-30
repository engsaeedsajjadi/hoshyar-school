/**
 * SYNTHETIC TEST BOOKS. Every word, title and page here is invented for the
 * tests. Nothing is taken from a real schoolbook.
 */
export type Item = { t: string; size?: number; x?: number; y: number };
/** A page is lines from the top, or placed items */
export type TestPage = string | Item[];

/** Last letter first, as they stand on the page from left to right */
const visual = (w: string) => [...w].reverse().join("");
const isRtl = (s: string) => /[\u0600-\u06FF]/.test(s);
/**
 * A PDF whose Persian text is stored as real schoolbooks store it: the words of
 * a line one after the other from left to right, letters in visual order, with
 * a table that maps the font's codes to letters.
 */
export function bookPdf(pages: TestPage[]): Uint8Array<ArrayBuffer> {
  const chars: string[] = [], code = (c: string) => { let i = chars.indexOf(c); if (i === -1) i = chars.push(c) - 1; return i + 1; };
  const hex = (n: number, w: number) => n.toString(16).padStart(w, "0"), width = 500;
  const show = (s: string, size: number, x: number, y: number) => `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm <${[...s].map((c) => hex(code(c), 2)).join("")}> Tj ET`;
  const line = (i: Item) => {
    const size = i.size ?? 12, w = (s: string) => ([...s].length * width * size) / 1000;
    if (!isRtl(i.t)) return show(i.t, size, i.x ?? 60, i.y);
    // Right to left: the last word stands first in the file.
    const words = i.t.split(" ").map((x) => (isRtl(x) ? visual(x) : x)).reverse();
    let x = i.x ?? 540 - words.reduce((n, s) => n + w(s) + size * 0.5, 0);
    return words.map((s) => { const out = show(s, size, Math.round(x * 100) / 100, i.y); x += w(s) + size * 0.5; return out; }).join("\n");
  };
  const bodies = pages.map((p) => (typeof p === "string" ? p.split("\n").map((t, i) => ({ t, y: 780 - i * 22 })) : p).filter((i) => i.t).map(line).join("\n"));
  const map = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange\n${Array.from({ length: Math.ceil(chars.length / 90) }, (_, k) => chars.slice(k * 90, k * 90 + 90)).map((part, k) => `${part.length} beginbfchar\n${part.map((c, i) => `<${hex(k * 90 + i + 1, 2)}> <${hex(c.codePointAt(0)!, 4)}>`).join("\n")}\nendbfchar`).join("\n")}\nendcmap end end`;
  if (chars.length > 254) throw new Error("too many different letters for one test font");
  const objs = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}]/Count ${pages.length}>>`, `<</Type/Font/Subtype/TrueType/BaseFont/TestOnly/FirstChar 0/LastChar 255/Widths[${Array(256).fill(width).join(" ")}]/ToUnicode 4 0 R/FontDescriptor<</Type/FontDescriptor/FontName/TestOnly/Flags 4/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>>>`, `<</Length ${map.length}>>stream\n${map}\nendstream`];
  bodies.forEach((b, i) => objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${b.length}>>stream\n${b}\nendstream`));
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return p; }), xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(Buffer.from(out, "latin1")) as Uint8Array<ArrayBuffer>;
}

export type TestChapter = { title: string; sections: { title: string; lines: string[] }[] };
export const PAGES_PER_SECTION = 2;
/** Three made-up chapters for each subject. The marked words are what tests look for. */
export const TEST_CHAPTERS: Record<"math" | "arabic" | "english", TestChapter[]> = {
  math: [
    { title: "شمردن دانه‌های آزمایشی", sections: [{ title: "دسته‌های ده‌تایی آزمون", lines: ["برای شمردن دانه‌های زرافشان آن‌ها را در دسته‌های ده‌تایی می‌گذاریم.", "مثال : سه دسته و چهار دانه می‌شود 34 دانه.", "تمرین : پنج دسته و دو دانه چند دانه است؟"] }, { title: "دانه‌های باقی مانده آزمون", lines: ["دانه‌هایی که در دسته جا نمی‌شوند باقی مانده نام دارند.", "تعریف : باقی مانده همیشه از اندازه دسته کوچک‌تر است."] }] },
    { title: "نردبان عددهای آزمایشی", sections: [{ title: "بالا رفتن از نردبان", lines: ["روی نردبان فیروزه‌ای هر پله یک عدد دارد.", "مثال : از پله 2 سه پله بالا برویم به پله 5 می‌رسیم."] }, { title: "پایین آمدن از نردبان", lines: ["پایین آمدن یعنی کم کردن.", "تمرین : از پله 7 چهار پله پایین بیایید."] }] },
    { title: "حیاط‌های مربعی آزمایشی", sections: [{ title: "دور حیاط آزمون", lines: ["دور حیاط با جمع چهار ضلع به دست می‌آید."] }, { title: "کف حیاط آزمون", lines: ["کف حیاط با شمردن کاشی‌ها به دست می‌آید."] }] },
  ],
  arabic: [
    { title: "سوق الاختبار", sections: [{ title: "متن سوق الاختبار", lines: ["ذَهَبَتِ الْمُعَلِّمَةُ إلی سوقِ الاختبارِ الفَیروزی.", "المعجم : سوق یعنی بازار"] }, { title: "قاعده روز آزمون", lines: ["اسم مذکر نشانه ندارد. این جمله ساختگی برای آزمایش است."] }] },
    { title: "حدیقه الاختبار", sections: [{ title: "متن حدیقه الاختبار", lines: ["فی الحَدیقَةِ شَجَرَةٌ لِلاِختِبارِ الذَّهَبی.", "التمرین : ترجم الجمله"] }] },
    { title: "مکتبه الاختبار", sections: [{ title: "متن مکتبه الاختبار", lines: ["فی المَکتَبَةِ کِتابٌ واحِدٌ لِلاِختِبارِ."] }] },
  ],
  english: [
    { title: "The Test Garden", sections: [{ title: "Garden Words", lines: ["In the zorple garden there is a test tree.", "Practice 1", "Say the words with a friend."] }, { title: "Garden Talk", lines: ["Hello, are you a test gardener?", "Yes, I am a test gardener."] }] },
    { title: "The Test Harbour", sections: [{ title: "Harbour Words", lines: ["The blimmer boat is in the test harbour."] }, { title: "Harbour Talk", lines: ["Where is your boat? It is here."] }] },
    { title: "The Test Library", sections: [{ title: "Library Words", lines: ["This quiet library has only test books."] }] },
  ],
};
const COVER = { math: "ریاضی", arabic: "عربی", english: "انگلیسی" }, FA_GRADE: Record<number, string> = { 6: "ششم", 7: "هفتم", 8: "هشتم" };
export type TestBook = { subject: "math" | "arabic" | "english"; year?: string; grade?: number; printing?: string; edition?: string; kind?: "student" | "workbook"; chapters?: TestChapter[]; /** positions in the file (from 1) that hold no text at all */ blank?: number[]; code?: string };
/** cover, imprint, contents, then the chapters. The first page of chapter one has the printed number 1. */
export const FRONT = 3;
export function testBook(b: TestBook): Uint8Array<ArrayBuffer> {
  const chapters = b.chapters ?? TEST_CHAPTERS[b.subject], year = b.year ?? "1405-1406", grade = FA_GRADE[b.grade ?? 7], name = `${b.kind === "workbook" ? "کتاب کار " : ""}${COVER[b.subject]}`, en = b.subject === "english", word = en ? "Lesson" : b.subject === "arabic" ? "درس" : "فصل";
  const pages: TestPage[] = [[{ t: name, size: 30, y: 600 }, { t: `پایه ${grade}`, size: 18, y: 540 }, { t: `سال تحصیلی ${year}`, y: 480 }, { t: "کتاب ساختگی برای آزمایش نرم افزار", y: 440 }], [{ t: `نام کتاب: ${name} ـ پایه ${grade} دوره اول متوسطه ـ ${b.code ?? "999"}`, y: 700 }, { t: `سال انتشار و نوبت چاپ: چاپ ${b.printing ?? "اول"} ${year.slice(0, 4)}`, y: 670 }, { t: "این فایل ساختگی است و از هیچ کتاب واقعی برداشته نشده است.", y: 640 }]];
  const toc: Item[] = [{ t: en ? "Contents" : "فهرست", size: 20, y: 780 }], body: TestPage[] = [];
  chapters.forEach((c, ci) => {
    toc.push({ t: en ? `${word} ${ci + 1}: ${c.title} ........ ${body.length + 1}` : `${word} ${ci + 1} : ${c.title} ........ ${body.length + 1}`, y: 740 - (toc.length - 1) * 24 });
    c.sections.forEach((s, si) => {
      const n = body.length + 1;
      body.push([{ t: String(n), size: 10, x: 290, y: 30 }, ...(si === 0 ? [{ t: `${word} ${ci + 1}`, size: 16, y: 790 }, { t: c.title, size: 24, y: 750 }] : []), { t: s.title, size: 17, y: 700 }, ...s.lines.map((t, i) => ({ t, y: 660 - i * 26 }))]);
      for (let k = 1; k < PAGES_PER_SECTION; k++) body.push([{ t: String(n + k), size: 10, x: 290, y: 30 }, { t: en ? `More made-up lines of ${s.title.toLowerCase()} for the test, page ${k + 1} of this part.` : `ادامه ساختگی ${s.title} برای آزمایش نرم افزار در صفحه بعد آمده است.`, y: 700 }]);
    });
  });
  const list = [...pages, toc, ...body];
  for (const p of b.blank ?? []) list[p - 1] = [];
  return bookPdf(list);
}
