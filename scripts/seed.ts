/** Base data: grade, subjects, outline, question bank, provider and the three teachers. Safe to run again: it never overwrites what a manager changed. */
import "./load-env";
import { and, eq } from "drizzle-orm";
import { db, pool, schema } from "../src/server/db";
import { DEFAULT_AGENTS, PROMPT_NOTE } from "../src/content/agents";
import { seedBank } from "../src/content/bank";
import { SUBJECTS } from "../src/content/curriculum";
import { CLOUDFLARE_MODELS } from "../src/server/ai/providers/cloudflare";
import { env } from "../src/server/env";

const s = schema;
async function main() {
  const [school] = await db.select().from(s.schools).limit(1);
  if (!school) await db.insert(s.schools).values({ name: process.env.SCHOOL_NAME || "مدرسه هوشیار" });
  await db.insert(s.grades).values({ number: 7, title: "پایه هفتم" }).onConflictDoNothing();
  const [grade] = await db.select().from(s.grades).where(eq(s.grades.number, 7));

  const topicIds = new Map<string, { id: string; subjectId: string }>();
  for (const sub of SUBJECTS) {
    const { chapters, ...fields } = sub;
    await db.insert(s.subjects).values(fields).onConflictDoNothing();
    const [row] = await db.select().from(s.subjects).where(eq(s.subjects.code, sub.code));
    for (const c of chapters) {
      await db.insert(s.curriculumChapters).values({ subjectId: row.id, gradeId: grade.id, chapterNumber: c.number, title: c.title }).onConflictDoNothing();
      const [ch] = await db.select().from(s.curriculumChapters).where(and(eq(s.curriculumChapters.subjectId, row.id), eq(s.curriculumChapters.gradeId, grade.id), eq(s.curriculumChapters.chapterNumber, c.number)));
      for (const [i, t] of c.topics.entries()) {
        await db.insert(s.curriculumTopics).values({ chapterId: ch.id, code: t.code, title: t.title, description: t.description, learningObjectives: t.objectives, sequence: i + 1 }).onConflictDoNothing();
        const [tr] = await db.select({ id: s.curriculumTopics.id }).from(s.curriculumTopics).where(eq(s.curriculumTopics.code, t.code));
        topicIds.set(t.code, { id: tr.id, subjectId: row.id });
      }
    }
  }
  const bank = seedBank().map(({ topic, key, ...q }) => ({ ...q, rubric: q.rubric ?? null, externalKey: key, topicId: topicIds.get(topic)!.id, subjectId: topicIds.get(topic)!.subjectId, origin: "system" as const }));
  let added = 0;
  for (let i = 0; i < bank.length; i += 100) added += (await db.insert(s.questions).values(bank.slice(i, i + 100)).onConflictDoNothing().returning({ id: s.questions.id })).length;

  await db.insert(s.aiProviders).values({ name: "Cloudflare Workers AI", kind: "cloudflare" }).onConflictDoNothing();
  const [cf] = await db.select().from(s.aiProviders).where(eq(s.aiProviders.kind, "cloudflare"));
  await db.insert(s.aiModels).values(CLOUDFLARE_MODELS.map((m) => ({ providerId: cf.id, modelName: m.model, inputNeurons: String(m.inputNeurons), outputNeurons: String(m.outputNeurons), supportsImages: m.images }))).onConflictDoNothing();
  let newPrompts = 0, drafts = 0;
  for (const a of DEFAULT_AGENTS) {
    const [agent] = await db.insert(s.aiAgents).values({ slug: a.slug, name: a.name, description: a.description, avatar: a.avatar, color: a.color }).onConflictDoNothing().returning({ id: s.aiAgents.id });
    if (!agent) {
      // An existing teacher gets the new version once. It is published only where nobody has changed the first one; otherwise it waits as a draft.
      const [old] = await db.select().from(s.aiAgents).where(eq(s.aiAgents.slug, a.slug));
      const had = await db.select().from(s.aiAgentPromptVersions).where(eq(s.aiAgentPromptVersions.agentId, old.id));
      if (had.some((v) => v.changeNote === PROMPT_NOTE)) continue;
      const untouched = had.length === 1 && had[0].createdBy === null, version = Math.max(0, ...had.map((v) => v.version)) + 1;
      await db.transaction(async (tx) => {
        if (untouched) await tx.update(s.aiAgentPromptVersions).set({ status: "archived" }).where(eq(s.aiAgentPromptVersions.id, had[0].id));
        await tx.insert(s.aiAgentPromptVersions).values({ agentId: old.id, version, systemPrompt: a.systemPrompt, learningRules: a.learningRules, changeNote: PROMPT_NOTE, status: untouched ? "published" : "draft", ...(untouched ? { publishedAt: new Date() } : {}) });
      });
      if (untouched) newPrompts++; else drafts++;
      continue;
    }
    const [sub] = await db.select().from(s.subjects).where(eq(s.subjects.code, a.subject));
    const [primary] = await db.select().from(s.aiAgentSubjects).where(and(eq(s.aiAgentSubjects.subjectId, sub.id), eq(s.aiAgentSubjects.isPrimary, true)));
    await db.insert(s.aiAgentSubjects).values({ agentId: agent.id, subjectId: sub.id, gradeId: grade.id, isPrimary: !primary });
    // modelName stays null: the agent then follows AI_DEFAULT_MODEL.
    await db.insert(s.aiAgentConfigs).values({ agentId: agent.id, providerId: cf.id, temperature: a.temperature, maxOutputTokens: a.maxOutputTokens, capabilities: a.capabilities });
    await db.insert(s.aiAgentPromptVersions).values({ agentId: agent.id, version: 1, systemPrompt: a.systemPrompt, learningRules: a.learningRules, changeNote: PROMPT_NOTE, status: "published", publishedAt: new Date() });
  }
  console.log(`seed: ok, topics: ${topicIds.size}, new questions: ${added}, default model: ${env().AI_DEFAULT_MODEL}, teacher prompts updated: ${newPrompts}, waiting as draft: ${drafts}`);
}
main().then(() => pool().end(), async (e) => { console.error("seed failed:", e.cause?.message ?? e.message); await pool().end().catch(() => {}); process.exit(1); });
