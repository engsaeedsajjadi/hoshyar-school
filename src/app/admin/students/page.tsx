import Link from "next/link";
import { ImportStudents, NewStudent } from "@/components/admin/students";
import { Pager } from "@/components/admin/pager";
import { Badge, Button, Card, Empty, Input, PageTitle, Select, Table } from "@/components/ui";
import { formatDate, relativeTime } from "@/domain/calendar";
import { can } from "@/domain/permissions";
import { requirePage } from "@/server/auth";
import { listClasses, listStudents } from "@/server/services/students";
import { z } from "zod";

const STATUS = { active: ["فعال", "good"], disabled: ["غیرفعال", "neutral"], blocked: ["مسدود", "bad"] } as const;
export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requirePage("reports.read"), q = await searchParams, classes = await listClasses(u);
  const f = { search: q.search?.slice(0, 100), classId: z.uuid().safeParse(q.classId).data, status: z.enum(["active", "disabled", "blocked"]).safeParse(q.status).data, page: Math.max(1, Number(q.page) || 1) };
  const r = await listStudents(u, f), manage = can(u.role, "students.manage");
  return (
    <><PageTitle title="دانش‌آموزان" action={manage ? <div className="flex flex-wrap gap-2"><ImportStudents /><NewStudent classes={classes} /></div> : undefined} />
      <Card><form className="mb-4 grid gap-2 sm:grid-cols-[1fr_12rem_10rem_auto]"><Input name="search" defaultValue={f.search} placeholder="نام، نام کاربری یا شناسه" aria-label="جست‌وجو" /><Select name="classId" defaultValue={f.classId ?? ""} aria-label="کلاس"><option value="">همه کلاس‌ها</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select><Select name="status" defaultValue={f.status ?? ""} aria-label="وضعیت"><option value="">همه وضعیت‌ها</option><option value="active">فعال</option><option value="disabled">غیرفعال</option><option value="blocked">مسدود</option></Select><Button type="submit" variant="outline">جست‌وجو</Button></form>
        {r.rows.length ? <><Table><thead><tr><th>نام</th><th>نام کاربری</th><th>شناسه</th><th>کلاس</th><th>وضعیت</th><th>آخرین ورود</th><th>ساخته شد</th></tr></thead><tbody>{r.rows.map((s) => <tr key={s.id}><td><Link className="font-semibold text-turq underline underline-offset-4" href={`/admin/students/${s.id}`}>{s.fullName}</Link></td><td><bdi dir="ltr">{s.username}</bdi></td><td><bdi dir="ltr">{s.studentNumber}</bdi></td><td>{s.className ?? "—"}</td><td><Badge tone={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge></td><td>{relativeTime(s.lastLoginAt)}</td><td>{formatDate(s.createdAt)}</td></tr>)}</tbody></Table><Pager page={r.page} pages={r.pages} query={{ search: f.search, classId: f.classId, status: f.status }} /></>
          : <Empty title={f.search || f.classId || f.status ? "کسی با این مشخصات پیدا نشد" : "هنوز دانش‌آموزی ثبت نشده است"}>{manage ? "یک نفر را اضافه کنید یا فهرست را از Excel وارد کنید." : null}</Empty>}</Card></>
  );
}
