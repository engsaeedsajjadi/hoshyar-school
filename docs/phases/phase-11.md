# گزارش فاز ۱۱: تدریس از روی کتاب

## ۱. قابلیت‌های پیاده‌سازی‌شده

بازیابی از کتاب فعال، ادامه از جای قبلی، نپریدن از فصل‌ها، پرامپت تازه سه معلم، بررسی صفحه‌های گفته‌شده و محاسبه‌ها، «منبع درس» برای دانش‌آموز، آزمون تدریس با سؤال واقعی

## ۲. فایل‌های تازه

`src/domain/grounding.ts`، `src/server/textbooks/evaluate.ts`

## ۳. فایل‌های تغییریافته

`src/server/ai/{retrieval,orchestrator,prompts}.ts`، `src/content/agents.ts`، `scripts/seed.ts`، `src/server/services/{learning,assessments,question-bank,student-home,agents-admin}.ts`، `src/components/student/{classroom,exam-picker}.tsx`

## ۴. Migration

`drizzle/0001_official_textbooks.sql` (یک فایل برای همه این مرحله)

## ۵. تست‌های اجراشده

درس هر سه معلم با کتاب ساختگی؛ نرسیدن کتاب تأییدنشده یا سال دیگر؛ حذف صفحه ساختگی؛ ماندن پیشرفت

## ۶. نتیجه

گذشت. جمع نهایی همه بخش‌ها ۳۳۶ از ۳۳۶ است؛ عددها از اجرای پایانی روی نسخه کامل‌اند.

## ۷. خطرهای باقی‌مانده

مدل واقعی از روی کتاب درس نداده است. آزمون تدریس هیچ درسی کامل نیست.

## ۸. فاز بعد

تست پایانی و راهنماها
