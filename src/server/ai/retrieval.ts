import { sql } from "drizzle-orm";
import { db, pool } from "../db";
import { hasVector } from "../db/vector";
import { getSettings } from "../services/settings";
import { embedTexts } from "./gateway";
import { searchTerms } from "@/domain/text";
import { schema } from "../db";
import { eq } from "drizzle-orm";
import type { SourceRef } from "../db/schema";

export type Passage = SourceRef & { content: string };
type Row = { id: string; source_id: string; title: string; source_type: string; chapter: string | null; page_start: number; page_end: number; content: string };

/** The configured embedding model, or null when semantic search is off. */
export async function embeddingModel() {
  const s = await getSettings();
  if (!s.embeddingProviderId || !s.embeddingModel || !(await hasVector(pool()))) return null;
  const [provider] = await db.select().from(schema.aiProviders).where(eq(schema.aiProviders.id, s.embeddingProviderId));
  return provider ? { provider, model: s.embeddingModel } : null;
}
export const vectorLiteral = (v: number[]) => `[${v.join(",")}]`;

/**
 * Finds approved passages for a question: full-text search always, semantic
 * search when it is configured, merged by reciprocal rank. Only sources that
 * were approved for this subject and that the agent may use are searched.
 */
export async function retrieve(input: { subjectId: string; gradeId: string; query: string; topicId: string | null; chapterId: string | null; agentId: string; useAllSources: boolean; limit?: number }): Promise<Passage[]> {
  const limit = input.limit ?? 3;
  const terms = searchTerms(input.query);
  const scope = sql`c.subject_id = ${input.subjectId} and s.grade_id = ${input.gradeId} and s.approval_status = 'approved'
    and (${input.useAllSources} or exists (select 1 from ai_agent_sources a where a.agent_id = ${input.agentId} and a.source_id = s.id))`;
  const cols = sql`c.id, c.source_id, s.title, s.source_type, ch.title as chapter, c.page_start, c.page_end, c.content`;
  const from = sql`source_chunks c join curriculum_sources s on s.id = c.source_id left join curriculum_chapters ch on ch.id = c.chapter_id`;
  const near = sql`(case when c.topic_id = ${input.topicId}::uuid then 0.5 when c.chapter_id = ${input.chapterId}::uuid then 0.25 else 0 end)`;

  const lists: Row[][] = [];
  if (terms.length) {
    // Terms contain letters and digits only (searchTerms strips punctuation), so they are safe inside a tsquery.
    const q = terms.map((t) => `${t.replace(/[^\p{L}\p{N}]/gu, "")}:*`).filter((t) => t.length > 2).join(" | ");
    if (q) lists.push((await db.execute<Row>(sql`select ${cols} from ${from} where ${scope} and c.tsv @@ to_tsquery('simple', ${q}) order by ts_rank_cd(c.tsv, to_tsquery('simple', ${q})) + ${near} desc, c.id limit 12`)).rows);
  }
  const embedding = await embeddingModel();
  if (embedding) {
    try {
      const [v] = await embedTexts(embedding.provider, embedding.model, [input.query.slice(0, 1500)]);
      lists.push((await db.execute<Row>(sql`select ${cols} from ${from} where ${scope} and c.embedding_model = ${embedding.model} and c.embedding is not null order by (c.embedding <=> ${vectorLiteral(v)}::vector) - ${near} * 0.1 limit 12`)).rows);
    } catch (e) { console.warn("[rag] semantic search skipped:", (e as Error).message); }
  }
  // Nothing matched the words: fall back to the opening passages of the topic being taught.
  if (!lists.some((l) => l.length) && (input.topicId || input.chapterId))
    lists.push((await db.execute<Row>(sql`select ${cols} from ${from} where ${scope} and (c.topic_id = ${input.topicId}::uuid or c.chapter_id = ${input.chapterId}::uuid) order by (c.topic_id = ${input.topicId}::uuid) desc nulls last, c.chunk_index limit 2`)).rows);

  const score = new Map<string, { row: Row; s: number }>();
  for (const list of lists) list.forEach((row, i) => { const e = score.get(row.id) ?? { row, s: 0 }; e.s += 1 / (60 + i); score.set(row.id, e); });
  return [...score.values()].sort((a, b) => b.s - a.s).slice(0, limit).map(({ row }, i) => ({
    n: i + 1, sourceId: row.source_id, title: row.title, official: row.source_type === "official_book", chapter: row.chapter, pageStart: row.page_start, pageEnd: row.page_end, content: row.content,
  }));
}
