import { z } from "zod";
const n = z.number().min(-1000).max(1000), label = z.string().max(12).optional();
export const diagramSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("number_line"), min: n, max: n, points: z.array(z.object({ x: n, label })).max(8).default([]), jumps: z.array(z.object({ from: n, to: n })).max(6).default([]) }).refine((d) => d.max - d.min >= 1 && d.max - d.min <= 40),
  z.object({ kind: z.literal("coordinate"), size: z.number().int().min(2).max(12).default(6), points: z.array(z.object({ x: n, y: n, label })).max(12).default([]), vectors: z.array(z.object({ from: z.tuple([n, n]), to: z.tuple([n, n]) })).max(6).default([]) }),
]);
export type DiagramData = z.infer<typeof diagramSchema>;
export function parseDiagram(source: string): DiagramData | null {
  try { const r = diagramSchema.safeParse(JSON.parse(source)); return r.success ? r.data : null; } catch { return null; }
}
