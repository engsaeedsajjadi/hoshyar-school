# آموزیار هوشمند | Hoshyar School

مدرسه مجازی پایه هفتم با سه معلم هوشمند (انگلیسی، عربی، ریاضی)، پنل دانش‌آموز و پنل مدیر. هوش مصنوعی فقط روی Cloudflare Workers AI اجرا می‌شود؛ هیچ مدلی روی کامپیوتر شما لازم نیست.

## اجرا روی ویندوز (PowerShell و Docker Desktop)

فایل را مثلاً در `D:\project\hoshyar-school` باز کنید و در همان پوشه:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
docker compose up -d --build
docker compose exec app npm run -s admin:create -- --username modir --name "نام شما"
```

- خط اول فایل `.env` را با رمزهای تصادفی می‌سازد.
- خط دوم برنامه و دیتابیس را می‌سازد و بالا می‌آورد. بار اول به اینترنت نیاز دارد.
- خط سوم حساب مدیر ارشد را می‌سازد و یک رمز یک‌بارمصرف نشان می‌دهد. هیچ حساب و رمز آماده‌ای در برنامه نیست.

حالا http://localhost:3000 را باز کنید و وارد شوید. اگر پورت ۳۰۰۰ مشغول است، در `.env` هر دو مقدار `APP_PORT` و `APP_URL` را عوض کنید و دوباره `docker compose up -d` بزنید. دیتابیس روی پورت 5460 است (`DB_PORT`).

روی لینوکس و مک به‌جای خط اول `./setup.sh` بزنید.

## وصل کردن هوش مصنوعی

تا وقتی این مقدارها خالی باشد، برنامه صریح می‌گوید هوش مصنوعی تنظیم نشده است. تعیین سطح، تمرین، آزمون و کارنامه بدون آن هم کار می‌کنند.

1. در Cloudflare حسابی با طرح **Workers Free** داشته باشید. طرح پولی لازم نیست و نباید فعال شود؛ دلیلش در [docs/quota.md](docs/quota.md) است.
2. در داشبورد Cloudflare، بخش Workers AI، گزینه Use REST API، شناسه حساب را بردارید و یک توکن با دسترسی Workers AI بسازید.
3. هر دو را در فایل `.env` بگذارید و توکن را برای کسی نفرستید، در چت هم ننویسید:

```
CLOUDFLARE_ACCOUNT_ID=...
CLOUDFLARE_API_TOKEN=...
```

4. برنامه را با مقدارهای تازه بالا بیاورید و اتصال واقعی را بسنجید:

```powershell
docker compose up -d
docker compose run --rm ai-check
```

فرمان دوم اتصال، هر سه معلم و مقایسه دو مدل را روی ۲۴ سؤال امتحان می‌کند و نتیجه را در پوشه `results` می‌نویسد. توکن و شناسه حساب در آن فایل‌ها نیست.

## کارهای روز اول مدیر

1. **کلاس‌ها:** یک کلاس بسازید.
2. **دانش‌آموزان:** یکی‌یکی یا با فایل Excel و CSV اضافه کنید. رمز اولیه همان لحظه یک بار نشان داده می‌شود.
3. **کتاب‌های رسمی:** دریافت را شروع کنید یا PDF هر کتاب را بارگذاری کنید. بعد فصل‌ها، شماره صفحه‌ها و صفحه‌های مشکوک را با کتاب چاپی بسنجید، تأیید و فعال کنید.
4. تا کتابی فعال نشود، معلم می‌گوید متن کتاب را ندارد و سرفصل پیشنهادی به کار می‌رود.

## اجرا بدون Docker (برای توسعه)

Node.js 22 یا تازه‌تر و PostgreSQL 16 لازم است. `DATABASE_URL` را در `.env` بگذارید، بعد:

```powershell
npm ci
npm run db:migrate
npm run db:seed
npm run admin:create -- --username modir --name "نام شما"
npm run dev
```

## راهنماها

| فایل | موضوع |
|---|---|
| [docs/deployment.md](docs/deployment.md) | انتشار روی Vercel و Supabase، یا یک سرور |
| [docs/quota.md](docs/quota.md) | سهمیه رایگان، ضمانت نبود هزینه و حد آن |
| [docs/architecture.md](docs/architecture.md) | معماری و دلیل انتخاب‌ها |
| [docs/database.md](docs/database.md) | جدول‌ها، نگاشت با مشخصات، migration |
| [docs/api.md](docs/api.md) | همه مسیرهای API |
| [docs/content-sources.md](docs/content-sources.md) | هر محتوا از کجا آمده است |
| [docs/backup.md](docs/backup.md) | پشتیبان‌گیری و بازگردانی |
| [docs/security.md](docs/security.md) | فهرست امنیت و محدودیت‌ها |
| [docs/testing.md](docs/testing.md) | تست‌ها و نتیجه واقعی آن‌ها |
| [docs/acceptance.md](docs/acceptance.md) | وضعیت معیارهای پذیرش |
| [docs/audit-textbooks.md](docs/audit-textbooks.md) | گزارش بررسی مرحله کتاب‌های رسمی |
| [docs/phases](docs/phases) | گزارش پایان هر فاز |

## خاموش کردن

`docker compose down` برنامه را خاموش می‌کند و داده‌ها می‌ماند. `docker compose down -v` داده‌ها را هم **برای همیشه پاک می‌کند**.
