# راهنمای انتشار

برنامه هنوز روی هیچ سروری منتشر نشده است. ساختن حساب، پذیرش شرایط سرویس‌ها و وارد کردن کلیدها با شماست.

## راه ۱: Vercel، Supabase و Cloudflare

### ۱. دیتابیس در Supabase

1. یک پروژه بسازید و رمز دیتابیس را نگه دارید.
2. از Connect دو نشانی بردارید: **Transaction pooler** (پورت 6543) برای برنامه و **Session pooler** (پورت 5432) برای migration.
3. از Database Settings، بخش SSL، گواهی را دانلود کنید. متن آن را در یک خط بنویسید و به‌جای هر سر خط `\n` بگذارید.
4. در Storage یک bucket **خصوصی** بسازید و از S3 connection یک کلید دسترسی بگیرید.

### ۲. ساخت جدول‌ها از کامپیوتر خودتان

در پوشه پروژه فایلی به نام `.env.cloud` بسازید (در git نمی‌رود)، بدون گیومه دور مقدارها:

```
DATABASE_URL=<Session pooler، پورت 5432>
MIGRATE_DATABASE_URL=<Session pooler، پورت 5432>
DATABASE_CA_CERT=-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----
APP_URL=https://<نشانی سایت>
APP_ENCRYPTION_KEY=<۶۴ رقم هگزادسیمال تازه>
SCHOOL_NAME=<نام مدرسه>
```

در نشانی‌ها `sslmode` ننویسید؛ گواهی کار آن را می‌کند. یک کلید تازه این‌طور ساخته می‌شود:

```powershell
docker run --rm hoshyar-school:1.1.0 node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

بعد (ایمیج را `docker compose build` می‌سازد):

```powershell
docker run --rm --env-file .env.cloud hoshyar-school:1.1.0 sh -c "npm run -s db:migrate && npm run -s db:seed"
docker run --rm --env-file .env.cloud hoshyar-school:1.1.0 npm run -s admin:create -- --username modir --name "نام شما"
```

برای هر نسخه تازه، اول پشتیبان بگیرید، بعد خط اول را دوباره بزنید و بعد برنامه را منتشر کنید.

### ۳. برنامه در Vercel

کد را به یک مخزن **خصوصی** بدهید و در Vercel واردش کنید، یا با ابزار Vercel CLI بفرستید. منطقه Functions را نزدیک دیتابیس بگذارید. این متغیرها را برای Production وارد کنید:

| متغیر | مقدار |
|---|---|
| `APP_URL` | نشانی نهایی با https. پیش از build لازم است |
| `APP_ENCRYPTION_KEY` | همان مقدار `.env.cloud` |
| `DATABASE_URL` | Transaction pooler، پورت 6543 |
| `DATABASE_CA_CERT` | همان گواهی |
| `DB_POOL_MAX` | `3` |
| `TRUST_PROXY` | `true` |
| `CRON_SECRET` | دست‌کم ۱۶ نویسه تصادفی |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT` | `https://<ref>.storage.supabase.co/storage/v1/s3` |
| `S3_REGION`، `S3_BUCKET`، `S3_ACCESS_KEY_ID`، `S3_SECRET_ACCESS_KEY` | از Supabase |
| `CLOUDFLARE_ACCOUNT_ID`، `CLOUDFLARE_API_TOKEN` | از Cloudflare، نوع Sensitive |

`vercel.json` پاک‌سازی شبانه را ساعت ۲۲:۳۰ UTC تنظیم می‌کند. همان اجرا کارهای کتاب‌ها و بررسی ماهانه فهرست رسمی را هم جلو می‌برد.

### ۴. پس از انتشار

1. `https://<نشانی>/api/health` باید `{"ok":true}` بدهد.
2. از یک گوشی با اینترنت همراه وارد شوید. این همان معیار «دستگاه نامرتبط» است.
3. در پنل، «ارائه‌دهنده‌ها»، آزمایش اتصال را بزنید و بعد به هر سه معلم یک پیام بفرستید.
4. یک PDF کوچک بارگذاری کنید تا فضای فایل هم امتحان شود.

### محدودیت‌های این راه

- **OCR داخلی روی Vercel نیست.** برای صفحه‌های اسکن‌شده دکمه «خواندن با هوش مصنوعی» هست که از سهمیه روزانه کم می‌کند. برای کتاب کاملاً اسکن‌شده، راه ۲ بهتر است.
- **طرح رایگان Vercel برای کار غیرتجاری است** و طرح رایگان Supabase پس از مدتی بی‌استفاده ماندن متوقف می‌شود. شرایط روز را پیش از استفاده جدی بخوانید.
- هر پیام حداکثر ۳۰۰ ثانیه وقت دارد. فایل‌ها در بخش‌های ۳ مگابایتی فرستاده می‌شوند، چون Vercel درخواست بزرگ‌تر از ۴٫۵ مگابایت نمی‌پذیرد.

## راه ۲: یک سرور با Docker

1. روی سرور لینوکسی با Docker: `./setup.sh`، سپس در `.env` مقدار `APP_URL=https://<دامنه>` و `TRUST_PROXY=true`.
2. یک پروکسی با HTTPS (مثل Caddy یا Nginx) جلوی پورت برنامه بگذارید و خود پورت را از بیرون ببندید. پروکسی باید `X-Forwarded-For` را بفرستد و پاسخ را buffer نکند.
3. `docker compose up -d --build` و سپس ساخت مدیر، مثل README.

نمونه Caddy:

```
school.example.com {
  reverse_proxy 127.0.0.1:3000 {
    flush_interval -1
  }
}
```

OCR فارسی و عربی در این راه هست.

## کتاب‌های رسمی

- **Docker:** سرویس `books` با بقیه بالا می‌آید و کارها را اجرا می‌کند.
- **Vercel:** کارها هنگام باز بودن صفحه همگام‌سازی و در کار شبانه پیش می‌روند. برای سرعت بیشتر، یک زمان‌بند می‌تواند هر چند دقیقه `/api/cron/books` را با سربرگ `Authorization: Bearer <CRON_SECRET>` صدا بزند.
- **OCR:** Tesseract فقط در ایمیج Docker هست. روی Vercel صفحه‌های اسکن‌شده با مدل Cloudflare و در حد سهمیه خوانده می‌شوند ([quota.md](quota.md)).
- **سایت رسمی:** در ۳۰ دسامبر ۲۰۲۶ گواهی `chap.sch.ir` منقضی بود و برای دامنه دیگری (`roshd.ir`) صادر شده بود. برنامه در این حالت چیزی دریافت نمی‌کند و دلیل را می‌نویسد. راه جایگزین، بارگذاری فایل در همان صفحه است. اگر سایت گواهی‌اش را درست کند، نیازی به تغییر برنامه نیست.

پیش از بارگذاری می‌شود دید برنامه از یک PDF چه می‌خواند. این فرمان چیزی ذخیره نمی‌کند:

```powershell
npm run books:check -- "D:\path\book.pdf" math
```

### ارتقا از 1.0.0

اول پشتیبان بگیرید. بعد `docker compose up -d --build` (یا در Supabase همان فرمان `db:migrate` و `db:seed`). پرامپت تازه سه معلم فقط وقتی خودکار منتشر می‌شود که نسخه اول را عوض نکرده باشید؛ وگرنه پیش‌نویس می‌ماند تا خودتان منتشرش کنید.

## به‌روزرسانی

پشتیبان بگیرید ([backup.md](backup.md))، کد تازه را جایگزین کنید، `docker compose up -d --build`. فایل `.env` را نگه دارید: اگر `APP_ENCRYPTION_KEY` عوض شود، کلیدهای ذخیره‌شده ارائه‌دهنده‌های دیگر خوانده نمی‌شوند.
