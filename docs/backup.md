# پشتیبان‌گیری

سه چیز لازم است: دیتابیس، فایل‌ها و فایل `.env`. هر سه اطلاعات دانش‌آموزان یا کلید دارند؛ رمزدار و جدا از سرور نگه دارید.

این فرمان‌ها با Docker امتحان شده‌اند: داده پاک شد و با همین روش برگشت.

## گرفتن

```powershell
mkdir backups -Force
docker compose exec -T db pg_dump -U hoshyar -Fc -f /tmp/hoshyar.dump hoshyar
docker compose cp db:/tmp/hoshyar.dump ./backups/db.dump
docker compose exec -T app tar czf /tmp/files.tgz -C /app storage
docker compose cp app:/tmp/files.tgz ./backups/files.tgz
Copy-Item .env ./backups/env.txt
```

بعد نام پوشه را تاریخ‌دار کنید و به جای امن ببرید.

## برگرداندن

داده‌های فعلی با محتوای پشتیبان **جایگزین می‌شوند**.

```powershell
docker compose stop app books nightly
docker compose cp ./backups/db.dump db:/tmp/restore.dump
docker compose exec -T db pg_restore -U hoshyar -d hoshyar --clean --if-exists /tmp/restore.dump
docker compose start app books nightly
docker compose cp ./backups/files.tgz app:/tmp/restore.tgz
docker compose exec -T app tar xzf /tmp/restore.tgz -C /app
```

## در Supabase

نشانی **Session pooler** را در فایل `.env.cloud` بگذارید و از ابزار همان نسخه PostgreSQL استفاده کنید. طرح رایگان پشتیبان خودکار قابل دانلود ندارد، پس خودتان بگیرید. فایل‌های Storage جدا هستند و باید جدا کپی شوند. این بخش امتحان نشده است.

## برنامه پیشنهادی

دیتابیس هر شب، فایل‌ها هفته‌ای یک بار، ۱۴ نسخه آخر. ماهی یک بار بازگردانی را روی یک نسخه آزمایشی امتحان کنید. دانش‌آموزی که حذف کرده‌اید در پشتیبان‌های قدیمی هست، پس آن‌ها را بیشتر از لازم نگه ندارید.
