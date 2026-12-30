import Link from "next/link";
import { SourcePoller, UploadSource } from "@/components/admin/sources";
import { ActButton } from "@/components/admin/kit";
import { Badge, Card, Empty, PageTitle, Table } from "@/components/ui";
import { formatDate } from "@/domain/calendar";
import { fa, faText } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { outline } from "@/server/services/curriculum";
import { listSources, SOURCE_TYPES } from "@/server/services/sources";

export default async function SourcesPage() {
  await requirePage("curriculum.manage");
  const [list, subjects] = await Promise.all([listSources(), outline()]);
  return (
    <><PageTitle title="کتاب‌ها و منابع" note="معلم هوشمند فقط از منبعی استفاده می‌کند که شما بررسی و تأیید کرده باشید." action={<UploadSource subjects={subjects.map((s) => ({ id: s.id, name: s.name, topics: s.chapters.flatMap((c) => c.topics.map((t) => ({ id: t.id, title: t.title, chapter: c.title }))) }))} />} />
      <SourcePoller active={list.some((s) => ["queued", "processing"].includes(s.processingStatus))} />
      <Card>{list.length ? <Table><thead><tr><th>عنوان</th><th>درس</th><th>نوع</th><th>وضعیت</th><th>صفحه‌ها</th><th>بارگذاری</th></tr></thead><tbody>{list.map((s) => <tr key={s.id}><td><Link href={s.sourceVersion !== null ? `/admin/curriculum/books/${s.id}` : `/admin/sources/${s.id}`} className="font-semibold text-turq underline underline-offset-4">{s.title}</Link></td><td>{s.subjectName}</td><td>{SOURCE_TYPES[s.sourceType]}{s.academicYear ? <span className="block text-sm text-soft">{faText(s.academicYear)}، نسخه {fa(s.sourceVersion)}</span> : null}</td>
        <td>{s.processingStatus === "failed" ? <span className="space-y-1"><Badge tone="bad">ناموفق</Badge><span className="block text-sm text-bad">{s.processingError}</span><ActButton size="sm" variant="outline" path={`/admin/curriculum/sources/${s.id}/process`} done="پردازش دوباره شروع شد.">دوباره</ActButton></span> : s.processingStatus === "queued" || s.processingStatus === "processing" ? <Badge tone="tone">در حال خواندن فایل</Badge> : s.approvalStatus === "approved" ? <Badge tone="good">تأیید شده</Badge> : s.approvalStatus === "rejected" ? <Badge>رد شده</Badge> : <Badge tone="warn">منتظر بررسی</Badge>}</td><td>{fa(s.pageMetadata.pageCount)}</td><td>{formatDate(s.createdAt)}</td></tr>)}</tbody></Table>
        : <Empty title="هنوز کتابی بارگذاری نشده است">فایل کتاب رسمی را از سایت سازمان پژوهش بگیرید و اینجا بارگذاری کنید. تا آن وقت معلم می‌گوید کتاب در دسترس نیست و چیزی را به کتاب نسبت نمی‌دهد.</Empty>}</Card></>
  );
}
