export const CAPABILITIES = {
  exercises: "تمرین تعاملی داخل گفت‌وگو",
  images: "دیدن تصویر تمرین",
  files: "خواندن فایل PDF و متن",
  diagrams: "رسم محور و دستگاه مختصات",
  media: "نمایش تصویرهای آموزشی مبحث",
  memory: "به‌روزرسانی حافظه آموزشی",
  grading: "تصحیح پاسخ تشریحی",
} as const;
export type Capability = keyof typeof CAPABILITIES;
export const ALL_CAPABILITIES = Object.keys(CAPABILITIES) as Capability[];

export const MODES = {
  from_zero: { label: "آموزش از صفر", tier: "standard", hint: "مبحث را از پایه و قدم‌به‌قدم یاد بگیر" },
  continue: { label: "ادامه درس", tier: "standard", hint: "از همان جا که ماندی ادامه بده" },
  fix: { label: "رفع اشکال", tier: "strong", hint: "سؤالی که در آن گیر کرده‌ای را بپرس" },
  practice: { label: "تمرین بیشتر", tier: "light", hint: "تمرین حل کن و بازخورد بگیر" },
  exam: { label: "آزمون", tier: "standard", hint: "معلم از تو سؤال می‌پرسد" },
  review: { label: "مرور مطالب قبلی", tier: "light", hint: "درس‌های قبلی را یادآوری کن" },
  exam_prep: { label: "آمادگی امتحان مدرسه", tier: "strong", hint: "برای امتحان مدرسه آماده شو" },
} as const;
export type Mode = keyof typeof MODES;
export const MODE_KEYS = Object.keys(MODES) as Mode[];
