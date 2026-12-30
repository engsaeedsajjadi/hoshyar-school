import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Classroom } from "@/components/student/classroom";
import { MODES, type Mode } from "@/domain/capabilities";
import { agentForSubject, agentProblem, AGENT_PROBLEMS } from "@/server/ai/agents";
import { requireStudentPage } from "@/server/auth";
import { currentTopic, subjectByCode, profileOf } from "@/server/services/learning";
import { conversationView, listConversations, subjectMap } from "@/server/services/student-home";

export const metadata: Metadata = { title: "کلاس" };
export default async function ClassPage({ params, searchParams }: { params: Promise<{ subject: string }>; searchParams: Promise<{ c?: string; mode?: string; topic?: string }> }) {
  const u = await requireStudentPage(), { subject: code } = await params, q = await searchParams;
  const s = await subjectByCode(code).catch(() => notFound());
  const [agent, chapters, conversations, profile] = await Promise.all([agentForSubject(s.id, u.gradeId), subjectMap(u.studentId, u.gradeId, s.id), listConversations(u.studentId, s.id), profileOf(u.studentId, s.id)]);
  const initial = z.uuid().safeParse(q.c).success ? await conversationView(u.studentId, q.c!).catch(() => null) : null;
  const problem = agent ? await agentProblem(agent.id) : ("disabled" as const);
  const wanted = z.uuid().safeParse(q.topic).success ? q.topic! : initial?.topicId;
  const topic = (await currentTopic(u.studentId, s.id, u.gradeId, wanted)) ?? (await currentTopic(u.studentId, s.id, u.gradeId));
  return (
    <Classroom key={initial?.id ?? "new"} subject={{ code: s.code, name: s.name, color: s.color, contentLang: s.contentLang }} teacher={agent ? { name: agent.name, avatar: agent.avatar } : { name: "معلم هوشمند", avatar: "spark" }} problem={problem ? AGENT_PROBLEMS[problem] : null}
      chapters={chapters} conversations={conversations.map((c) => ({ ...c, updatedAt: c.updatedAt.toISOString() }))} initial={initial} startTopicId={topic?.id ?? null} startMode={q.mode && q.mode in MODES ? (q.mode as Mode) : (initial?.mode as Mode | undefined) ?? (conversations.length ? "continue" : "from_zero")} placementDone={!!profile.placementCompletedAt} />
  );
}
