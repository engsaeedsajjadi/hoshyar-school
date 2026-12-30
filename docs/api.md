# API

همه مسیرها JSON می‌گیرند و می‌دهند، مگر جایی که گفته شده. همه از `src/server/http.ts` می‌گذرند: بررسی مبدأ، نشست، مجوز، محدودیت درخواست، بررسی ورودی و شکل یکسان خطا.

- **نشست:** کوکی `hoshyar` (با https: `__Host-hoshyar`). مسیر ورود آن را می‌سازد.
- **درخواست نوشتن** باید `Origin` همین سایت را داشته باشد.
- **دانش‌آموز** همیشه از نشست خوانده می‌شود. هیچ مسیری شناسه دانش‌آموز را از خود او نمی‌پذیرد.
- **مورد متعلق به دیگری** پاسخ 404 می‌گیرد، تا بودن یا نبودنش هم معلوم نشود.
- **خطا:** `{"error":{"code":"...","message":"متن فارسی"}}`

| کد HTTP | معنی |
|---|---|
| 401 | وارد نشده |
| 403 | اجازه ندارد، مبدأ نادرست، یا باید رمز اولیه را عوض کند |
| 409 | تداخل، مثل نام تکراری یا پاسخ در حال نوشتن |
| 413، 415، 422 | حجم، نوع یا مقدار نادرست |
| 429 | تعداد زیاد درخواست یا رسیدن به سقف روزانه خود دانش‌آموز |
| 502، 503 | خطای هوش مصنوعی، تنظیم نبودن آن، صف پر یا پایان سهمیه (`quota_exhausted`) |

مجوزها: دانش‌آموز `learn`؛ ناظر `reports.read` فقط برای کلاس‌های خودش؛ مدیر همه بخش‌ها به‌جز پنج مورد؛ مدیر ارشد همه. آن پنج مورد: `providers.manage`، `staff.manage`، `settings.manage`، `audit.read`، `safety.read_message`.

## ورود و حساب

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `POST` | `/api/auth/change-password` | تغییر رمز | هر کاربر | `currentPassword`، `newPassword` (دست‌کم ۱۰ نویسه) |
| `POST` | `/api/auth/forgot` | درخواست رمز تازه؛ پاسخ همیشه یکسان است | همه | `username` |
| `POST` | `/api/auth/login` | ورود | همه | `username`، `password` |
| `POST` | `/api/auth/logout` | خروج | هر کاربر | — |
| `GET` | `/api/auth/session` | کاربر فعلی | همه | — |
| `DELETE` | `/api/auth/sessions/:sessionId` | پایان یک نشست خود | هر کاربر | — |
| `GET` | `/api/auth/sessions` | نشست‌های فعال خود کاربر | هر کاربر | — |

## دانش‌آموز

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `GET` | `/api/student/dashboard` | داشبورد | `learn` | — |
| `GET POST` | `/api/student/learning-plan` | برنامه هفته؛ POST آن را از نو می‌سازد | `learn` | — |
| `GET` | `/api/student/profile` | مشخصات خود | `learn` | — |
| `GET` | `/api/student/progress` | پیشرفت و کارنامه | `learn` | — |

## معلم هوشمند

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `POST` | `/api/ai/chat` | پیام به معلم، پاسخ SSE | `learn` | `subject`، `mode`، `text`، `clientMessageId`، اختیاری: `conversationId`، `topicId`، `fileIds` (تا ۳) |
| `POST` | `/api/ai/continue-lesson` | شروع یا ادامه درس، پاسخ SSE | `learn` | `subject`، اختیاری: `mode`، `topicId` |
| `POST` | `/api/ai/conversations/:id/finish` | پایان جلسه | `learn` | — |
| `GET DELETE` | `/api/ai/conversations/:id` | متن یا حذف یک گفت‌وگو | `learn` | — |
| `GET` | `/api/ai/conversations` | فهرست گفت‌وگوها | `learn` | query: `subject` |
| `POST` | `/api/ai/files` | فرستادن تصویر، PDF یا متن | `learn` | فرم: `file` |
| `GET` | `/api/teachers` | معلم‌های درس‌های خود دانش‌آموز | `learn` | — |

## تمرین و آزمون

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `GET` | `/api/assessments/:id` | یک آزمون خود | `learn` | — |
| `POST` | `/api/assessments/answer` | ثبت یک پاسخ | `learn` | `attemptId`، `questionId`، `answer` |
| `POST` | `/api/assessments/objection` | اعتراض به نمره | `learn` | `answerId`، `reason` |
| `GET` | `/api/assessments/results` | نتیجه‌ها | `learn` | — |
| `POST` | `/api/assessments/start` | شروع تعیین سطح، تمرین یا آزمون | `learn` | `kind`، `subject`، اختیاری: `topicId`، `chapterId`، `assignmentId`، `count` |
| `POST` | `/api/assessments/submit` | پایان آزمون و نمره | `learn` | `attemptId` |

## پنل مدیر

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `PUT` | `/api/admin/agents/:id/config` | مدل، دما، طول پاسخ، قابلیت‌ها، منابع، سقف‌ها | `agents.manage` | — |
| `POST` | `/api/admin/agents/:id/prompts/:versionId` | انتشار یا بازگردانی یک نسخه | `agents.manage` | `action`: `publish` یا `restore` |
| `POST` | `/api/admin/agents/:id/prompts` | نسخه تازه پرامپت | `agents.manage` | `systemPrompt`، `learningRules`، `changeNote`، `publish` |
| `GET PATCH DELETE` | `/api/admin/agents/:id` | جزئیات، ویرایش، حذف منطقی | `agents.manage` | — |
| `GET POST` | `/api/admin/agents/:id/sandbox` | تاریخچه و اجرای آزمایش | `agents.manage` | `message`، `versionIds` (یک یا دو)، `mode`، `model` |
| `GET POST` | `/api/admin/agents` | معلم‌های هوشمند | `agents.manage` | مشخصات معلم و `prompt` |
| `GET` | `/api/admin/ai-usage` | مصرف، سهمیه و خطاها | `usage.read` | query: `days` |
| `GET` | `/api/admin/analytics` | گزارش مدرسه | `reports.read` | — |
| `DELETE` | `/api/admin/assignments/:id` | حذف تکلیف | `assignments.manage` | — |
| `GET POST` | `/api/admin/assignments` | تکلیف کلاس | `assignments.manage` | `classId`، `subjectId`، `kind`، `title`، `questionCount`، `dueAt`، `topicId` یا `chapterId` |
| `GET` | `/api/admin/audit` | رویدادها | `audit.read` | query: `page`، `action` |
| `PUT` | `/api/admin/chapters/:id/order` | ترتیب مباحث | `curriculum.manage` | `topicIds` |
| `PATCH DELETE` | `/api/admin/chapters/:id` | ویرایش و حذف فصل | `curriculum.manage` | — |
| `POST` | `/api/admin/chapters` | فصل تازه | `curriculum.manage` | `subjectId`، `chapterNumber`، `title` |
| `GET PATCH DELETE` | `/api/admin/classes/:id` | گزارش، ویرایش، حذف کلاس | GET: `reports.read`؛ PATCH: `classes.manage`؛ DELETE: `classes.manage` | — |
| `GET POST` | `/api/admin/classes` | کلاس‌ها | GET: `reports.read`؛ POST: `classes.manage` | `name`، `academicYear` مثل `1405-1406` |
| `POST` | `/api/admin/curriculum/sources/:id/approval` | تأیید یا رد | `curriculum.manage` | `decision` |
| `GET` | `/api/admin/curriculum/sources/:id/pages/:pageId/image` | تصویر صفحه | `curriculum.manage` | — |
| `POST` | `/api/admin/curriculum/sources/:id/pages/:pageId/read` | خواندن صفحه با مدل تصویری | `curriculum.manage` | — |
| `PATCH` | `/api/admin/curriculum/sources/:id/pages/:pageId` | اصلاح متن یا فصل یک صفحه | `curriculum.manage` | `text`، `chapterId`، `topicId`، `applyToFollowing` |
| `POST` | `/api/admin/curriculum/sources/:id/process` | استخراج دوباره متن | `curriculum.manage` | — |
| `GET DELETE` | `/api/admin/curriculum/sources/:id` | جزئیات و حذف منبع | `curriculum.manage` | — |
| `GET POST` | `/api/admin/curriculum/sources` | فهرست منابع؛ POST پس از رسیدن همه بخش‌ها | `curriculum.manage` | `uploadId`، `subjectId`، `title`، `sourceType`، `firstPageNumber`، اختیاری: `topicId`، `publisher`، `edition` |
| `PUT` | `/api/admin/curriculum/upload/:uploadId/:part` | یک بخش فایل، بایت خام | `curriculum.manage` | — |
| `POST` | `/api/admin/curriculum/upload` | شروع بارگذاری بخش‌بخش | `curriculum.manage` | `name`، `size` |
| `POST` | `/api/admin/grading/:id` | نمره | `grading.review` | `points`، `feedback` |
| `GET` | `/api/admin/grading` | پاسخ‌های منتظر تصحیح انسانی | `grading.review` | — |
| `DELETE` | `/api/admin/media/:id` | حذف تصویر آموزشی | `curriculum.manage` | — |
| `GET PUT` | `/api/admin/providers/:id/models` | نرخ مدل‌ها | GET: `agents.manage`؛ PUT: `providers.manage` | — |
| `PATCH DELETE` | `/api/admin/providers/:id` | ویرایش و حذف | `providers.manage` | — |
| `POST` | `/api/admin/providers/:id/test` | یک درخواست واقعی کوچک | `providers.manage` | `model` |
| `GET POST` | `/api/admin/providers` | ارائه‌دهنده‌ها؛ کلید فقط نوشتنی است | GET: `agents.manage`؛ POST: `providers.manage` | `name`، `kind`، `baseUrl`، `apiKey` |
| `PUT PATCH DELETE` | `/api/admin/questions/:id` | ویرایش، روشن و خاموش، حذف | `questions.manage` | — |
| `POST` | `/api/admin/questions/draft` | پیش‌نویس سؤال با هوش مصنوعی | `questions.manage` | `topicId`، `count`، `difficulty` |
| `GET POST` | `/api/admin/questions` | بانک سؤال | `questions.manage` | `topicId`، `question` |
| `POST` | `/api/admin/reset-requests/:id` | پذیرش یا رد | `students.manage` | `approve` |
| `GET` | `/api/admin/reset-requests` | درخواست‌های فراموشی رمز | `students.manage` | — |
| `POST` | `/api/admin/safety/:id/message` | باز کردن همان یک پیام؛ در audit ثبت می‌شود | `safety.read_message` | — |
| `POST` | `/api/admin/safety/:id` | ثبت رسیدگی | `safety.review` | `note` |
| `GET` | `/api/admin/safety` | گزارش‌های ایمنی بدون متن | `safety.review` | — |
| `GET PUT` | `/api/admin/settings` | تنظیمات | `settings.manage` | — |
| `POST` | `/api/admin/staff/:id/password` | رمز تازه همکار | `staff.manage` | — |
| `PATCH` | `/api/admin/staff/:id` | ویرایش همکار | `staff.manage` | `fullName`، `status`، `classIds` |
| `GET POST` | `/api/admin/staff` | همکاران | `staff.manage` | `fullName`، `username`، `role` |
| `POST` | `/api/admin/students/:id/narrative` | تحلیل متنی از عددهای کارنامه | `students.manage` | — |
| `POST` | `/api/admin/students/:id/password` | رمز یک‌بارمصرف تازه | `students.manage` | — |
| `GET PATCH DELETE` | `/api/admin/students/:id` | پرونده، ویرایش، حذف کامل | GET: `reports.read`؛ PATCH: `students.manage`؛ DELETE: `students.manage` | هر کدام از فیلدهای بالا یا `status` |
| `DELETE` | `/api/admin/students/:id/sessions` | پایان همه نشست‌های او | `students.manage` | — |
| `POST` | `/api/admin/students/import` | ورود گروهی CSV یا XLSX | `students.manage` | فرم: `file`، و `dryRun=false` برای ذخیره (بی آن فقط بررسی می‌کند) |
| `GET POST` | `/api/admin/students` | فهرست و ساخت دانش‌آموز؛ رمز اولیه در پاسخ | GET: `reports.read`؛ POST: `students.manage` | `fullName`، `username`، `studentNumber`، `classId` |
| `PATCH` | `/api/admin/subjects/:id` | ویرایش و خاموش کردن درس | `curriculum.manage` | — |
| `GET POST` | `/api/admin/subjects` | درس‌ها | `curriculum.manage` | — |
| `POST` | `/api/admin/topics/:id/media` | تصویر آموزشی | `curriculum.manage` | فرم: `file` و شرح |
| `PATCH DELETE` | `/api/admin/topics/:id` | ویرایش و حذف مبحث | `curriculum.manage` | — |
| `POST` | `/api/admin/topics` | مبحث تازه | `curriculum.manage` | `chapterId`، `title`، `description`، `learningObjectives` |

## کتاب‌های رسمی

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `GET` | `/api/admin/curriculum/sync` | وضعیت سه کتاب، فهرست رسمی، دامنه‌ها و سابقه | `curriculum.manage` | اختیاری: `year`، `gradeId` |
| `POST` | `/api/admin/curriculum/sync` | شروع یافتن و دریافت | `curriculum.manage` | `academicYear`، `gradeId`، `subjectIds` |
| `POST` | `/api/admin/curriculum/sync/download` | دریافت از نشانی رسمی که مدیر وارد کرده یا از فهرست برداشته | `curriculum.manage` | `academicYear`، `gradeId`، `subjectId`، `url` |
| `POST` | `/api/admin/curriculum/sync/run` | اجرای کارهای سررسیدشده | `curriculum.manage` | — |
| `POST` | `/api/admin/curriculum/sync/jobs/:id/retry` | تلاش دوباره | `curriculum.manage` | — |
| `POST` | `/api/admin/curriculum/sync/hosts` | پذیرش یا رد دامنه دانلودی که خود فهرست رسمی به آن پیوند داده | `settings.manage` | `host`، `approve` |
| `GET PATCH` | `/api/admin/curriculum/books/:id` | مشخصات، ساختار، ایرادها و نسخه‌های دیگر | `curriculum.manage` | فیلدهای شناسنامه |
| `PUT` | `/api/admin/curriculum/books/:id/outline` | اصلاح فصل‌ها، بخش‌ها و پیوند با مبحث‌های قبلی | `curriculum.manage` | `chapters` |
| `POST` | `/api/admin/curriculum/books/:id/pages` | ثبت بازبینی صفحه‌ها | `curriculum.manage` | `pages`، `result` |
| `POST` | `/api/admin/curriculum/books/:id/approve` | تأیید با هر ۱۰ مورد | `curriculum.manage` | `checklist` |
| `POST` | `/api/admin/curriculum/books/:id/activate` | فعال کردن نسخه | `curriculum.manage` | — |
| `POST` | `/api/admin/curriculum/books/:id/withdraw` | خروج از تأیید یا رد | `curriculum.manage` | `decision` |
| | `/api/admin/curriculum/books/:id/compare` | مقایسه دو نسخه | `curriculum.manage` | نسخه دیگر |
| | `/api/admin/curriculum/books/:id/questions` و زیرمسیرهای `:questionId`، `run`، `verdict` | آزمون تدریس از روی کتاب | `curriculum.manage` | `page`، `question`، `answer` |

## سیستم

| روش | مسیر | کار | دسترسی | ورودی |
|---|---|---|---|---|
| `GET` | `/api/cron/maintenance` | کارهای شبانه، و کارهای سررسیدشده کتاب‌ها | کلید CRON | — |
| `GET` | `/api/cron/books` | فقط کارهای کتاب‌ها؛ هر چند دقیقه می‌شود صدایش زد | کلید CRON | — |
| `GET` | `/api/files/:id` | دریافت فایل، فقط برای صاحب یا کسی که اجازه دارد | هر کاربر | — |
| `GET` | `/api/health` | سلامت برنامه و دیتابیس | همه | — |

## رویدادهای پاسخ زنده (SSE)

`/api/ai/chat` و `/api/ai/continue-lesson` این رویدادها را می‌فرستند:

| رویداد | داده |
|---|---|
| `meta` | شناسه گفت‌وگو، پیام و مبحث |
| `waiting` | جای دانش‌آموز در صف |
| `delta` | تکه بعدی متن |
| `exercise` | تمرینی که سرور بررسی کرده و آماده پاسخ است |
| `done` | پایان، با منبع‌ها و وضعیت پیام |
| `error` | کد و پیام فارسی خطا |

`clientMessageId` جلوی دوباره فرستادن یک پیام را می‌گیرد.
