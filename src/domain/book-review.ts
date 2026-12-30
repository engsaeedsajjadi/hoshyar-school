/** What a person confirms, book in hand, before a textbook version can reach students. */
export const REVIEW_ITEMS = {
  year: "سال تحصیلی درست است", grade: "پایه درست است", subject: "درس درست است", edition: "چاپ یا ویرایش درست است", title: "عنوان کتاب درست است",
  pages: "متن همه صفحه‌ها کامل است", toc: "فهرست با کتاب یکی است", page_numbers: "شماره صفحه‌ها با کتاب چاپی یکی است", ocr: "صفحه‌های خوانده‌شده از تصویر بازبینی شده است", mapping: "مرز فصل‌ها و بخش‌ها درست است",
} as const;
export type ReviewKey = keyof typeof REVIEW_ITEMS;
export const REVIEW_KEYS = Object.keys(REVIEW_ITEMS) as [ReviewKey, ...ReviewKey[]];

/** Steps of a synchronisation, in the words of the admin page */
export const JOB_LABELS = { pending: "در صف", discovering: "جست‌وجو در فهرست رسمی", downloading: "دریافت فایل", validating: "بررسی فایل", extracting: "خواندن متن صفحه‌ها", indexing: "ساختن فصل‌ها", awaiting_review: "منتظر بررسی شما", approved: "تأیید شده", unchanged: "بدون تغییر", failed: "ناموفق" } as const;
export const VERSION_LABELS = { candidate: "منتظر تأیید", approved: "تأیید شده، غیرفعال", active: "فعال برای تدریس", historical: "نسخه پیشین", rejected: "رد شده" } as const;
export const ORIGIN_LABELS = { toc: "فهرست کتاب", header: "نام درس کنار صفحه", heading: "تیتر صفحه", manual: "واردشده توسط مدیر" } as const;
export const bookName = (code: string, name: string) => ({ math: "کتاب ریاضی", arabic: "کتاب عربی", english: "کتاب انگلیسی" })[code] ?? `کتاب ${name}`;
