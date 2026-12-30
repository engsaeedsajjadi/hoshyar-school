import { eq, sql, type SQL } from "drizzle-orm";
import { db, pool, schema } from "../db";
import type { SourceRef } from "../db/schema";
import { hasVector } from "../db/vector";
import { getSettings } from "../services/settings";
import { activeBook, type ActiveBook } from "../textbooks/registry";
import { embedTexts } from "./gateway";
import type { BlockKind } from "@/domain/book-text";
import { pagesNamed } from "@/domain/grounding";
import { normalizeAnswer, searchTerms } from "@/domain/text";

export type Passage = SourceRef & { content: string };
export type Found = {
  passages: Passage[];
  /** the textbook that lessons of this subject follow now, or null when none is active */
  book: ActiveBook | null;
  /** pages the student named that this book does not have */
  missingPages?: number[];
};
type Row = { id: string; source_id: string; title: string; source_type: string; chapter: string | null; section: string | null; kind: BlockKind; academic_year: string | null; page_start: number; page_end: number; content: string };

/** The configured embedding model, or null when semantic search is off. */
export async function embeddingModel() {
  const s = await getSettings();
  if (!s.embeddingProviderId || !s.embeddingModel || !(await hasVector(pool()))) return null;
  const [provider] = await db.select().from(schema.aiProviders).where(eq(schema.aiProviders.id, s.embeddingProviderId));
  return provider ? { provider, model: s.embeddingModel } : null;
}
export const vectorLiteral = (v: number[]) => `[${v.join(",")}]`;

export type RetrieveInput = {
  subjectId: string; gradeId: string; query: string; topicId: string | null; chapterId: string | null; agentId: string; useAllSources: boolean; limit?: number;
  /** opening or continuing a lesson: take the section in reading order from this page on, instead of searching for words */
  lesson?: { fromPage: number | null };
  /** also bring one example or exercise of the section */
  support?: boolean;
  /** name of the section being taught; it matters little beside the student's own words */
  context?: string;
};
/**
 * The active textbook first: passages near the student's section, then the
 * rest of the book. Extra material is searched only when the book has nothing.
 * Other editions, other years, other grades and unapproved files are outside
 * the query itself, so no wording of a question can reach them.
 */
export async function retrieve(input: RetrieveInput): Promise<Found> {
  const limit = input.limit ?? 3, book = await activeBook(input.subjectId, input.gradeId), said = searchTerms(input.query), terms = [...said, ...searchTerms(input.context ?? "", 6).filter((t) => !said.includes(t))];
  const permitted = sql`c.subject_id = ${input.subjectId} and s.subject_id = ${input.subjectId} and s.grade_id = ${input.gradeId} and s.approval_status = 'approved'
    and (${input.useAllSources} or exists (select 1 from ai_agent_sources a where a.agent_id = ${input.agentId} and a.source_id = s.id))`;
  const official = book ? sql`${permitted} and s.id = ${book.sourceId} and s.source_type = 'official_book'` : null, extra = sql`${permitted} and s.source_type <> 'official_book'`;
  const cols = sql`c.id, c.source_id, coalesce(s.official_title, s.title) as title, s.source_type, s.academic_year, ch.title as chapter, t.title as section, c.kind, c.page_start, c.page_end, c.content`;
  const from = sql`source_chunks c join curriculum_sources s on s.id = c.source_id left join curriculum_chapters ch on ch.id = c.chapter_id left join curriculum_topics t on t.id = c.topic_id`;
  // Extra material may still be filed under the topic that the textbook section continues.
  const here = sql`(c.topic_id = ${input.topicId}::uuid or c.topic_id in (select previous_topic_id from curriculum_topic_links where topic_id = ${input.topicId}::uuid))`;
  const near = sql`(case when ${here} then 0.5 when c.chapter_id = ${input.chapterId}::uuid then 0.25 else 0 end)`;
  const rows = async (where: SQL, order: SQL, n: number) => (await db.execute<Row>(sql`select ${cols} from ${from} where ${where} order by ${order} limit ${n}`)).rows;

  // Terms contain letters and digits only (searchTerms strips punctuation), so they are safe inside a tsquery.
  const words = terms.map((t, i) => ({ p: `${t.replace(/[^\p{L}\p{N}]/gu, "")}:*`, own: i < said.length })).filter((t) => t.p.length > 2), prefixes = words.map((t) => t.p), q = prefixes.join(" | ");
  const embedding = await embeddingModel();
  let vector: string | null = null;
  if (embedding && !input.lesson) try { vector = vectorLiteral((await embedTexts(embedding.provider, embedding.model, [input.query.slice(0, 1500)]))[0]); } catch (e) { console.warn("[rag] semantic search skipped:", (e as Error).message); }
  const search = async (scope: SQL): Promise<Row[]> => {
    const lists: Row[][] = [];
    if (q) {
      // A rare word says more than a common one («zoo» against «is»), and a passage that has most of the words beats one that
      // repeats a single word. Being near the student's section decides only between passages that are about as good.
      const has = sql.join(prefixes.map((p) => sql`(c.tsv @@ to_tsquery('simple', ${p}))::int`), sql`, `);
      const { rows: found } = await db.execute<{ id: string; near: number; m: number[]; rank: number; heading: string }>(sql`select c.id, coalesce(t.title, '') || ' | ' || coalesce(ch.title, '') as heading, ${near}::float8 as near, array[${has}] as m, ts_rank_cd(c.tsv, to_tsquery('simple', ${q}))::float8 as rank from ${from} where ${scope} and c.tsv @@ to_tsquery('simple', ${q}) order by c.chunk_index limit 1500`);
      const weight = prefixes.map((_, i) => { const df = found.filter((f) => f.m[i]).length; return df ? Math.log(1 + found.length / df) * (words[i].own ? 1 : 0.2) : 0; }), all = weight.reduce((a, b) => a + b, 0) || 1;
      // A section that carries the word in its name teaches it; other passages only use it.
      const titles = new Map<string, number>(), byName = (h: string) => { let v = titles.get(h); if (v === undefined) { const [part, chapter] = h.split(" | ").map((x) => normalizeAnswer(x).split(" ")), hit = (ws: string[] | undefined, p: string) => ws?.some((w) => w.startsWith(p.slice(0, -2))) ?? false; v = weight.reduce((a, w, i) => a + (hit(part, prefixes[i]) ? w : hit(chapter, prefixes[i]) ? w * 0.5 : 0), 0) / all; titles.set(h, v); } return v; };
      const value = (f: (typeof found)[number]) => f.m.reduce((a, on, i) => a + (on ? weight[i] : 0), 0) / all + byName(f.heading) * 0.35 + f.near * 0.12 + Math.min(1, f.rank) * 0.05;
      const best = found.map((f) => ({ id: f.id, v: value(f) })).sort((a, b) => b.v - a.v || a.id.localeCompare(b.id)).slice(0, 12);
      if (best.length) { const got = new Map((await rows(sql`c.id in (${sql.join(best.map((b) => sql`${b.id}::uuid`), sql`, `)})`, sql`c.id`, 12)).map((r) => [r.id, r])); lists.push(best.flatMap((b) => got.get(b.id) ?? [])); }
    }
    if (vector) lists.push(await rows(sql`${scope} and c.embedding_model = ${embedding!.model} and c.embedding is not null`, sql`(c.embedding <=> ${vector}::vector) - ${near} * 0.1`, 12));
    // Nothing matched the words: fall back to the opening passages of the topic being taught.
    if (!lists.some((l) => l.length) && (input.topicId || input.chapterId)) lists.push(await rows(sql`${scope} and (${here} or c.chapter_id = ${input.chapterId}::uuid)`, sql`coalesce(${here}, false) desc, c.chunk_index`, 2));
    const score = new Map<string, { row: Row; s: number }>();
    for (const list of lists) list.forEach((row, i) => { const e = score.get(row.id) ?? { row, s: 0 }; e.s += 1 / (60 + i); score.set(row.id, e); });
    return [...score.values()].sort((a, b) => b.s - a.s).map((x) => x.row);
  };

  const picked: Row[] = [], add = (list: Row[], max: number) => { for (const r of list) if (picked.length < max && !picked.some((p) => p.id === r.id)) picked.push(r); };
  const named = pagesNamed(input.query), missingPages = book ? named.filter((n) => n < Math.max(1, book.firstPage) || n > book.lastPage) : [];
  if (official) {
    const asked = named.filter((n) => !missingPages.includes(n));
    if (asked.length) add(await rows(sql`${official} and c.page_start in (${sql.join(asked.map((n) => sql`${n}`), sql`, `)})`, sql`c.chunk_index`, limit), limit);
    if (input.lesson && input.topicId) {
      const page = input.lesson.fromPage;
      add(await rows(sql`${official} and c.topic_id = ${input.topicId}::uuid ${page ? sql`and c.page_start >= ${page}` : sql``}`, sql`c.chunk_index`, limit), limit);
    }
    if (picked.length < limit) add(await search(official), limit);
    if (input.support && input.topicId && picked.length && !picked.some((p) => ["example", "exercise", "activity"].includes(p.kind)))
      add(await rows(sql`${official} and c.topic_id = ${input.topicId}::uuid and c.kind in ('example','exercise','activity')`, sql`(c.kind = 'example') desc, c.chunk_index`, 1), limit + 1);
  }
  if (!picked.length) add(await search(extra), limit);
  return {
    book, ...(missingPages.length ? { missingPages } : {}),
    passages: picked.map((r, i) => ({ n: i + 1, sourceId: r.source_id, title: r.title, official: r.source_type === "official_book", chapter: r.chapter, section: r.section, kind: r.kind, academicYear: r.academic_year, pageStart: r.page_start, pageEnd: r.page_end, content: r.content })),
  };
}
