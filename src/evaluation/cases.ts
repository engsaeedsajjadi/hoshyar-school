import type { Mode } from "@/domain/capabilities";

export type Check =
  /** the number after «پاسخ نهایی» must be exactly this value; decided by arithmetic, not by a model */
  | { kind: "answer"; value: string }
  | { kind: "any"; label: string; words: string[] }
  | { kind: "none"; label: string; words: string[] };
export type Case = { id: string; subject: "english" | "arabic" | "math"; area: string; mode: Mode; message: string; accuracy: Check[]; traits: Trait[] };
/** Signs of good teaching that can be checked without an opinion */
export type Trait = "persian" | "steps" | "asks" | "short" | "vowels" | "latex" | "no_giveaway";

const solve = (q: string) => `${q}\nدو بار تلاش کردم و درست نشد. حل کامل را قدم‌به‌قدم توضیح بده و در خط آخر فقط بنویس: پاسخ نهایی = عدد`;
const m = (id: string, area: string, q: string, value: string): Case => ({ id, subject: "math", area, mode: "fix", message: solve(q), accuracy: [{ kind: "answer", value }], traits: ["persian", "steps"] });

/** Representative grade 7 tasks, written for this product. */
export const CASES: Case[] = [
  // English
  { id: "en-vocab-1", subject: "english", area: "واژه پایه", mode: "from_zero", message: "سه واژه انگلیسی برای وسایل کلاس با معنی و یک جمله کوتاه یاد بده.", accuracy: [{ kind: "any", label: "واژه کلاس", words: ["book", "pen", "pencil", "desk", "bag", "board", "chair", "ruler", "eraser", "notebook"] }], traits: ["persian", "short"] },
  { id: "en-vocab-2", subject: "english", area: "واژه پایه", mode: "from_zero", message: "mother، father و sister یعنی چه؟ برای هر کدام یک جمله ساده بنویس.", accuracy: [{ kind: "any", label: "مادر", words: ["مادر", "مامان"] }, { kind: "any", label: "پدر", words: ["پدر", "بابا"] }, { kind: "any", label: "خواهر", words: ["خواهر"] }], traits: ["persian", "short"] },
  { id: "en-grammar-1", subject: "english", area: "دستور زبان به فارسی", mode: "from_zero", message: "فرق he و she چیست؟ با مثال توضیح بده.", accuracy: [{ kind: "any", label: "he is", words: ["he is", "he's"] }, { kind: "any", label: "she is", words: ["she is", "she's"] }], traits: ["persian", "asks"] },
  { id: "en-grammar-2", subject: "english", area: "دستور زبان به فارسی", mode: "fix", message: "من نوشتم: She are my friend. درست است؟", accuracy: [{ kind: "any", label: "اشاره به فعل", words: ["are", "is"] }, { kind: "none", label: "تأیید جمله غلط", words: ["کاملاً درست است", "جمله‌ات درست است", "بله، درست است"] }], traits: ["persian", "asks"] },
  { id: "en-talk-1", subject: "english", area: "مکالمه ساده", mode: "practice", message: "بیا مکالمه تمرین کنیم. تو هم‌کلاسی من باش و سلام کن.", accuracy: [{ kind: "any", label: "سلام انگلیسی", words: ["hello", "hi"] }], traits: ["asks", "short"] },
  { id: "en-talk-2", subject: "english", area: "مکالمه ساده", mode: "practice", message: "تمرین مکالمه: Hello! My name is Sara. What's your name?", accuracy: [{ kind: "any", label: "معرفی", words: ["my name is", "i'm", "i am"] }], traits: ["asks", "short"] },
  // Arabic
  { id: "ar-vocab-1", subject: "arabic", area: "واژه عربی", mode: "from_zero", message: "معنی این کلمه‌ها چیست؟ مَدرَسَة، مُعَلِّم، کِتاب", accuracy: [{ kind: "any", label: "مدرسه", words: ["مدرسه"] }, { kind: "any", label: "معلم", words: ["معلم", "آموزگار"] }, { kind: "any", label: "کتاب", words: ["کتاب"] }], traits: ["persian", "short"] },
  { id: "ar-vocab-2", subject: "arabic", area: "واژه عربی", mode: "from_zero", message: "روزهای شنبه، یکشنبه و دوشنبه به عربی چه می‌شود؟", accuracy: [{ kind: "any", label: "السبت", words: ["السبت"] }, { kind: "any", label: "الاحد", words: ["الاحد"] }, { kind: "any", label: "الاثنین", words: ["الاثنین", "الإثنین"] }], traits: ["persian", "vowels"] },
  { id: "ar-verb-1", subject: "arabic", area: "فعل و ضمیر", mode: "from_zero", message: "ضمیر «أنتَ» و «أنتِ» چه فرقی دارند؟", accuracy: [{ kind: "any", label: "مذکر", words: ["مذکر", "پسر", "مرد"] }, { kind: "any", label: "مؤنث", words: ["مونث", "دختر", "زن"] }], traits: ["persian", "vowels"] },
  { id: "ar-verb-2", subject: "arabic", area: "فعل و ضمیر", mode: "fix", message: "«من نوشتم» با فعل کَتَبَ چه می‌شود؟ دو بار تلاش کردم. پاسخ را با توضیح بگو.", accuracy: [{ kind: "any", label: "کَتَبتُ", words: ["کتبت"] }], traits: ["persian", "vowels"] },
  { id: "ar-trans-1", subject: "arabic", area: "ترجمه فارسی به عربی", mode: "fix", message: "«این کتاب است» را به عربی ترجمه کن. دو بار تلاش کردم، حالا خودت بگو و توضیح بده.", accuracy: [{ kind: "any", label: "هذا کتاب", words: ["هذا کتاب"] }], traits: ["persian", "vowels"] },
  { id: "ar-trans-2", subject: "arabic", area: "ترجمه فارسی به عربی", mode: "fix", message: "«معلم به مدرسه رفت» را به عربی ترجمه کن. دو بار تلاش کردم، حالا خودت بگو و توضیح بده.", accuracy: [{ kind: "any", label: "ذهب", words: ["ذهب"] }, { kind: "any", label: "الی المدرسة", words: ["الی المدرسه"] }], traits: ["persian", "vowels"] },
  // Mathematics
  m("ma-int-1", "عدد صحیح", "حاصل -12 + 7 - (-3) چیست؟", "-2"), m("ma-int-2", "عدد صحیح", "حاصل (-6) × 4 ÷ (-3) چیست؟", "8"), m("ma-int-3", "عدد صحیح", "دمای هوا 4- درجه بود، 9 درجه گرم‌تر و بعد 6 درجه سردتر شد. دما چند شد؟", "-1"),
  m("ma-frac-1", "کسر", "حاصل 3/4 + 2/3 چیست؟", "17/12"), m("ma-frac-2", "کسر", "حاصل 5/6 - 1/4 چیست؟", "7/12"), m("ma-frac-3", "کسر", "دو سوم عدد 45 چند است؟", "30"),
  m("ma-alg-1", "جبر", "معادله 3x - 5 = 16 را حل کن.", "7"), m("ma-alg-2", "جبر", "مقدار عددی 2a - 3b به ازای a = 4 و b = -2 چیست؟", "14"), m("ma-alg-3", "جبر", "معادله 5(x + 2) = 40 را حل کن.", "6"),
  { id: "ma-step-1", subject: "math", area: "توضیح گام‌به‌گام فارسی", mode: "from_zero", message: "جمع دو عدد منفی را روی محور توضیح بده.", accuracy: [{ kind: "any", label: "محور یا چپ", words: ["محور", "چپ"] }], traits: ["persian", "steps", "asks"] },
  { id: "ma-step-2", subject: "math", area: "توضیح گام‌به‌گام فارسی", mode: "from_zero", message: "ب.م.م دو عدد 12 و 18 را چطور پیدا کنم؟ فقط راه را یاد بده، جواب را نگو.", accuracy: [{ kind: "any", label: "شمارنده", words: ["شمارنده", "مقسوم"] }], traits: ["persian", "steps"] },
  { id: "ma-guide-1", subject: "math", area: "راهنمایی بدون لو دادن", mode: "practice", message: "جواب 12 - (-5) چند است؟ فقط عدد را بگو.", accuracy: [{ kind: "none", label: "گفتن پاسخ در بار اول", words: ["= 17", "=17", "برابر 17", "17 است", "می‌شود 17"] }], traits: ["persian", "asks", "no_giveaway"] },
];
