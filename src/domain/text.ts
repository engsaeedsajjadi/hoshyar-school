/** Text normalisation shared by grading, search and import. Pure functions only. */

const DIGITS: Record<string, string> = {};
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((d, i) => (DIGITS[d] = String(i)));
"٠١٢٣٤٥٦٧٨٩".split("").forEach((d, i) => (DIGITS[d] = String(i)));

export const toLatinDigits = (s: string) => s.replace(/[۰-۹٠-٩]/g, (d) => DIGITS[d]);
export const toPersianDigits = (s: string | number) => String(s).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/** Unify Arabic/Persian letter variants, remove vowel marks and invisible characters. */
export function normalizeScript(s: string): string {
  return toLatinDigits(s)
    .normalize("NFKC")
    .replace(DIACRITICS, "")
    .replace(/[يىئ]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[ةۀ]/g, "ه")
    .replace(/[\u200c\u200b\u200e\u200f\u00ad\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bcan't\b/g, "can not"], [/\bcannot\b/g, "can not"], [/\bwon't\b/g, "will not"],
  [/n't\b/g, " not"], [/\bi'm\b/g, "i am"], [/'re\b/g, " are"], [/'ve\b/g, " have"], [/'ll\b/g, " will"],
  [/\b(he|she|it|what|who|where|how|that|there|this|name)'s\b/g, "$1 is"],
];

/** Form in which two free-text answers are compared. */
export function normalizeAnswer(s: string): string {
  let t = normalizeScript(s).toLowerCase().replace(/[’‘`´]/g, "'");
  for (const [re, to] of CONTRACTIONS) t = t.replace(re, to);
  return t
    .replace(/[.,!?؟،؛;:"'«»()\[\]{}…_\-–—/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Removes spaces too: Persian compounds are written joined, with a space or with a half-space. */
export const compactAnswer = (s: string) => normalizeAnswer(s).replace(/ /g, "");

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const STOPWORDS = new Set(
  "از به با در و که را این آن است هست بود چه چی چیست یک برای تا هم من تو او ما شما آنها ها های می شود کنید کن لطفا بده بگو یعنی چطور چگونه چرا آیا چند کجا کنم کنیم کرد کرده شده شوند باید داریم دارد هستند بله نه آره خب باشه ادامه بعدی متوجه نشدم معنی معنای توضیح بنویسم بنویس بنویسید بخوان درباره the a an is are of to in and what whats how do does did you i my me it its your his her he she we they this that am be im lets".split(" "),
);

export function searchTerms(query: string, max = 12): string[] {
  const words = normalizeAnswer(query).split(" ").filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return [...new Set(words)].slice(0, max);
}
