import Link from "next/link";
import { AgentActions, NewAgent } from "@/components/admin/agents";
import { Avatar } from "@/components/learn/avatar";
import { Alert, Badge, Button, Card, Empty, PageTitle } from "@/components/ui";
import { fa } from "@/lib/utils";
import { AGENT_PROBLEMS } from "@/server/ai/agents";
import { requirePage } from "@/server/auth";
import { listAgents } from "@/server/services/agents-admin";
import { listSubjects } from "@/server/services/learning";

export default async function AgentsPage() {
  await requirePage("agents.manage");
  const [list, subjects] = await Promise.all([listAgents(), listSubjects()]);
  return (
    <><PageTitle title="معلم‌های هوشمند" note="هر معلم پرامپت، مدل، منبع و سقف مصرف خودش را دارد." action={<NewAgent subjects={subjects.map(({ id, name }) => ({ id, name }))} />} />
      {list.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map((a) => (
        <Card key={a.id} data-tone={a.color} className="flex flex-col"><div className="flex items-start gap-3"><Avatar kind={a.avatar} className="size-16" /><div className="min-w-0"><h2 className="text-lg">{a.name}</h2><code dir="ltr" className="text-sm text-soft">{a.slug}</code><div className="mt-1 flex flex-wrap gap-1"><Badge tone={a.status === "active" ? "good" : "neutral"}>{a.status === "active" ? "فعال" : "غیرفعال"}</Badge>{a.isPrimary ? <Badge tone="tone">معلم {a.subjectName}</Badge> : a.subjectName ? <Badge>{a.subjectName}، ذخیره</Badge> : null}</div></div></div>
          <p className="mt-3 text-soft">{a.description}</p>
          <dl className="my-4 grid grid-cols-2 gap-2 text-sm [&_dd]:font-semibold [&_dt]:text-soft"><div className="col-span-2"><dt>مدل</dt><dd className="break-all"><bdi dir="ltr">{a.modelName ?? "—"}</bdi></dd></div><div><dt>نسخه پرامپت</dt><dd>{a.version ? fa(a.version) : "منتشر نشده"}</dd></div><div><dt>درخواست در ۳۰ روز</dt><dd>{fa(a.requests)}{a.errors ? <span className="text-bad">، {fa(a.errors)} خطا</span> : null}</dd></div></dl>
          {a.problem && a.problem !== "disabled" ? <Alert tone="warn" className="mb-4">{AGENT_PROBLEMS[a.problem]}</Alert> : null}
          <div className="mt-auto flex flex-wrap gap-2"><Button asChild size="sm"><Link href={`/admin/ai-teachers/${a.id}`}>مدیریت</Link></Button><AgentActions agent={{ id: a.id, name: a.name, status: a.status }} /></div></Card>))}</div> : <Card><Empty title="هنوز معلمی نیست" /></Card>}</>
  );
}
