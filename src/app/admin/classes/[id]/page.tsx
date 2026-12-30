import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Bar, Card, CardHead, Empty, PageTitle, Table } from "@/components/ui";
import { relativeTime } from "@/domain/calendar";
import { fa } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { classReport } from "@/server/services/reports";

export default async function ClassPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePage("reports.read"), { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const r = await classReport(u, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  return (
    <div className="space-y-5"><PageTitle title={`کلاس ${r.cls.name}`} note={`${fa(r.rows.length)} دانش‌آموز`} />
      <Card><CardHead title="میانگین کلاس" /><ul className="grid gap-5 sm:grid-cols-3">{r.subjects.map((s) => <li key={s.code} data-tone={s.color}><div className="mb-1 flex justify-between"><span>{s.name}</span><b>{s.average === null ? "—" : `${fa(s.average)}٪`}</b></div><Bar value={s.average ?? 0} label={`میانگین ${s.name}`} /></li>)}</ul></Card>
      <Card><CardHead title="مقایسه دانش‌آموزان" note="درصد پیشرفت هر درس" />{r.rows.length ? <Table><thead><tr><th>نام</th>{r.subjects.map((s) => <th key={s.code}>{s.name}</th>)}<th>میانگین</th><th>آزمون‌ها</th><th>آخرین ورود</th></tr></thead><tbody>{r.rows.map((m) => <tr key={m.id}><td><Link href={`/admin/students/${m.id}`} className="font-semibold text-turq underline underline-offset-4">{m.fullName}</Link></td>{r.subjects.map((s) => <td key={s.code} data-tone={s.color}><span className="flex items-center gap-2"><Bar value={m.progress[s.code]} label={`${m.fullName}، ${s.name}`} className="w-16" />{fa(m.progress[s.code])}٪</span></td>)}<td><b>{fa(m.average)}٪</b></td><td>{m.examAverage === null ? "—" : `${fa(m.examAverage)}٪`}</td><td>{relativeTime(m.lastLoginAt)}</td></tr>)}</tbody></Table> : <Empty title="این کلاس هنوز دانش‌آموزی ندارد" />}</Card>
    </div>
  );
}
