import Link from "next/link";
import { ClassActions, NewClass } from "@/components/admin/school";
import { Bar, Card, Empty, PageTitle, Table } from "@/components/ui";
import { can } from "@/domain/permissions";
import { fa } from "@/lib/utils";
import { requirePage } from "@/server/auth";
import { classReport } from "@/server/services/reports";
import { listClasses } from "@/server/services/students";

export default async function ClassesPage() {
  const u = await requirePage("reports.read"), list = await listClasses(u), manage = can(u.role, "classes.manage");
  const rows = await Promise.all(list.map(async (c) => ({ ...c, average: (await classReport(u, c.id)).average })));
  return (
    <><PageTitle title="کلاس‌ها" action={manage ? <NewClass /> : undefined} /><Card>{rows.length ? <Table><thead><tr><th>کلاس</th><th>پایه</th><th>سال تحصیلی</th><th>اعضا</th><th>میانگین پیشرفت</th>{manage ? <th><span className="sr-only">کارها</span></th> : null}</tr></thead><tbody>{rows.map((c) => <tr key={c.id}><td><Link href={`/admin/classes/${c.id}`} className="font-semibold text-turq underline underline-offset-4">{c.name}</Link></td><td>{c.gradeTitle}</td><td>{c.academicYear.split("-").map((y) => Number(y).toLocaleString("fa-IR", { useGrouping: false })).join("-")}</td><td>{fa(c.members)}</td><td><span className="flex items-center gap-2"><Bar value={c.average ?? 0} label={`میانگین ${c.name}`} className="w-24" />{c.average === null ? "—" : `${fa(c.average)}٪`}</span></td>{manage ? <td><ClassActions cls={{ id: c.id, name: c.name, academicYear: c.academicYear }} /></td> : null}</tr>)}</tbody></Table> : <Empty title="هنوز کلاسی نیست">{manage ? "اول کلاس بسازید، بعد دانش‌آموزان را به آن بدهید." : "هنوز کلاسی به شما داده نشده است."}</Empty>}</Card></>
  );
}
