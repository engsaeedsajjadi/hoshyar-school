import { notFound } from "next/navigation";
import { z } from "zod";
import { AgentWorkbench } from "@/components/admin/agents";
import { requirePage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { FIXED_RULES } from "@/server/ai/prompts";
import { agentDetail, listTestRuns } from "@/server/services/agents-admin";
import { listSubjects } from "@/server/services/learning";
import { listSources } from "@/server/services/sources";

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("agents.manage");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const d = await agentDetail(id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const [subjects, sources, runs] = await Promise.all([listSubjects(), listSources(), listTestRuns(id)]);
  return <AgentWorkbench d={d} fixedRules={FIXED_RULES} runs={runs} subjects={subjects.map(({ id, name }) => ({ id, name }))} sources={sources.filter((s) => s.subjectId === d.subjectId).map((s) => ({ id: s.id, title: s.title, approved: s.approvalStatus === "approved" }))} />;
}
