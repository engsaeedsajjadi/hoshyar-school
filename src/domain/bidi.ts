export type Run = { lang: "fa" | "en" | "ar"; text: string };
const MARKS = /[\u064B-\u0652\u0670\u0653-\u0655]/g;
const WORD = "[\\u0621-\\u064A\\u0671\\u067E\\u0686\\u0698\\u06A9\\u06AF\\u06CC\\u06C0-\\u06C3\\u064B-\\u0655\\u0670\\u0640]+";
const LATIN = "[A-Za-z][A-Za-z0-9'’.,?!:;()/&+-]*(?:\\s+[A-Za-z0-9'’(][A-Za-z0-9'’.,?!:;()/&+-]*)*";

/** A Persian word may carry one mark («حتماً», «بنّا»); a vocalised Arabic word carries several. */
const vocalised = (w: string) => (w.match(MARKS)?.length ?? 0) >= 2;

/** Splits mixed text so that Arabic gets a font made for vowel marks and English keeps its own direction. */
export function languageRuns(text: string): Run[] {
  const out: Run[] = [];
  const push = (lang: Run["lang"], t: string) => { if (!t) return; const last = out[out.length - 1]; if (last?.lang === lang) last.text += t; else out.push({ lang, text: t }); };
  let at = 0;
  for (const m of text.matchAll(new RegExp(`(${LATIN})|(${WORD})`, "g"))) {
    const isArabic = !!m[2] && vocalised(m[2]);
    if (!m[1] && !isArabic) continue;
    const between = text.slice(at, m.index), last = out[out.length - 1];
    // Words of one Arabic phrase stay together, with the spaces between them.
    if (isArabic && last?.lang === "ar" && /^[\s،]*$/.test(between)) push("ar", between + m[2]);
    else { push("fa", between); push(m[1] ? "en" : "ar", m[0]); }
    at = m.index + m[0].length;
  }
  push("fa", text.slice(at));
  return out;
}
