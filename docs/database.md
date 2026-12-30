# دیتابیس

۵۷ جدول، در دو migration: `drizzle/0000_init.sql` (۴۹ جدول) و `drizzle/0001_official_textbooks.sql` (۸ جدول تازه و ستون‌های تازه). تعریف نوع‌دار: `src/server/db/schema.ts`.

## اجرای migration

`npm run db:migrate` (در Docker خودکار). فقط فایل‌های تازه را اجرا می‌کند و تکرارش بی‌خطر است. این فرمان دو کار دیگر هم می‌کند: اگر pgvector باشد ستون `embedding` را اضافه می‌کند، و Row Level Security را روی همه جدول‌ها روشن می‌کند تا API عمومی Supabase چیزی نشان ندهد.

برای تغییر: `schema.ts` را ویرایش کنید، `npx drizzle-kit generate --name <نام>` را بزنید، فایل SQL ساخته‌شده را بخوانید، پشتیبان بگیرید و بعد `db:migrate` را اجرا کنید.

`npm run db:seed` پایه، سه درس، سرفصل پیشنهادی، ۶۳۲ سؤال و سه معلم را می‌گذارد. تکرارش چیزی را که مدیر عوض کرده بازنویسی نمی‌کند.

## جدول‌های خواسته‌شده و معادل آن‌ها

| در مشخصات | در این پروژه |
|---|---|
| Users، Students، Classes، Subjects | `users`، `students`، `classes`، `subjects` |
| Teachers | `ai_agents` + `ai_agent_configs` + `ai_agent_subjects` (مشخصات دوم دقیق‌تر بود، پس جدول تکراری ساخته نشد) |
| CurriculumChapters، Topics، Sources | `curriculum_chapters`، `curriculum_topics`، `curriculum_sources` |
| Conversations، Messages | `conversations`، `messages` |
| LearningProfiles، TopicMastery، MistakeRecords، LearningPlans | `learning_profiles`، `topic_mastery`، `mistake_records`، `learning_plans` |
| Assessments، Questions، Attempts، Answers | `assessments`، `assessment_questions`، `assessment_attempts`، `assessment_answers` |
| AIUsageLogs و `ai_agent_usage` | `ai_agent_usage` (یک جدول برای هر دو) |
| AuditLogs | `audit_logs` |
| `ai_agents`، `ai_agent_prompt_versions`، `ai_providers`، `ai_agent_configs`، `ai_agent_subjects`، `ai_agent_usage`، `ai_agent_test_runs` | با همین نام‌ها |

جدول‌های تکمیلی: `schools`، `grades`، `sessions`، `password_reset_requests`، `class_supervisors`، `files`، `uploads`، `source_pages`، `source_chunks`، `topic_media`، `questions` (بانک)، `assignments`، `mastery_snapshots`، `student_achievements`، `report_narratives`، `safety_events`، `message_attachments`، `ai_models`، `ai_agent_sources`، `ai_daily_quota`، `ai_queue`، `ai_response_cache`، `rate_limits`، `app_settings`.

## کتاب‌های رسمی (نسخه 1.1)

| جدول | کار |
|---|---|
| `curriculum_sources` (ستون‌های تازه) | هر ردیف یک نسخه از یک کتاب است: سال تحصیلی، کد، عنوان، ناشر، چاپ، نشانی رسمی، نشانی واقعی دانلود، زمان دریافت و بررسی، SHA-256، وضعیت همگام‌سازی و آخرین خطا |
| `curriculum_source_versions` | شماره نسخه و وضعیت: منتظر، تأییدشده، فعال، پیشین، ردشده. برای هر درس، پایه و سال فقط یک نسخه فعال ممکن است و خود دیتابیس این را نگه می‌دارد |
| `textbook_catalog` | آنچه در فهرست رسمی دیده شده |
| `curriculum_sync_jobs`، `curriculum_sync_logs` | کارهای پس‌زمینه و سابقه هر مرحله |
| `official_download_hosts` | دامنه‌هایی که فهرست رسمی به آن‌ها پیوند داده و تصمیم مدیر |
| `textbook_outlines` | فهرست استخراج‌شده از کتاب، همان‌طور که خوانده شد، و وضعیت بررسی آن |
| `curriculum_topic_links` | هر بخش کتاب ادامه کدام مبحث قبلی است |
| `textbook_questions` | سؤال‌های واقعی کتاب برای آزمون تدریس |

ارتقا هیچ مبحث، سؤال، گفت‌وگو یا پیشرفتی را پاک نمی‌کند. این روی دیتابیس نسخه 1.0.0 با داده یک دانش‌آموز آزموده شد: ۷۰ مبحث، ۶۳۲ سؤال و ردیف‌های پیشرفت دست‌نخورده ماند.

## سیاست حذف

| چه چیزی حذف شود | نتیجه |
|---|---|
| دانش‌آموز | گفت‌وگو، حافظه، آزمون، نشست و فایل‌های او هم حذف می‌شود. رکورد مصرف بدون نام می‌ماند |
| کلاس | تا وقتی دانش‌آموز دارد حذف نمی‌شود |
| معلم هوشمند | حذف منطقی؛ گفت‌وگوها و گزارش‌ها می‌ماند |
| منبع درسی | صفحه‌ها، قطعه‌ها و فایل آن حذف می‌شود |
| همکار | حساب غیرفعال می‌شود، حذف نمی‌شود |

متن گفت‌وگو و رویدادها بعد از دوره نگه‌داری (پیش‌فرض ۴۰۰ روز، در تنظیمات) هر شب پاک می‌شوند. نمره و پیشرفت فقط با حذف دانش‌آموز پاک می‌شود. گفت‌وگویی که گزارش ایمنی باز دارد تا بررسی نگه داشته می‌شود.
