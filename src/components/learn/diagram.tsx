import { useId } from "react";
import { parseDiagram, type DiagramData } from "@/domain/diagram";
import { fa } from "@/lib/utils";

/** Draws a number line or a coordinate plane from checked numbers. While the block is still streaming, nothing is shown. */
export function Diagram({ source }: { source: string }) {
  const d = parseDiagram(source), id = useId().replace(/[^a-zA-Z0-9]/g, "");
  if (!d) return null;
  return <figure dir="ltr" className="my-2 overflow-x-auto rounded-xl border border-line bg-white p-2">{d.kind === "number_line" ? <Line d={d} id={id} /> : <Plane d={d} id={id} />}</figure>;
}
const num = (v: number) => (v < 0 ? "−" : "") + fa(Math.abs(v), 2);
const Arrow = ({ id }: { id: string }) => <defs><marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 8 4 0 8Z" fill="var(--tone)" /></marker></defs>;

function Line({ d, id }: { d: Extract<DiagramData, { kind: "number_line" }>; id: string }) {
  const W = 460, pad = 26, x = (v: number) => pad + ((v - d.min) / (d.max - d.min)) * (W - 2 * pad), y = 78;
  const step = d.max - d.min > 24 ? 5 : d.max - d.min > 14 ? 2 : 1, ticks: number[] = [];
  for (let v = Math.ceil(d.min / step) * step; v <= d.max; v += step) ticks.push(v);
  return (
    <svg viewBox={`0 0 ${W} 116`} className="mx-auto w-full max-w-lg min-w-80" role="img" aria-label={`محور عددها از ${num(d.min)} تا ${num(d.max)}${d.points.length ? `، نقطه‌ها: ${d.points.map((p) => num(p.x)).join("، ")}` : ""}${d.jumps.length ? `، حرکت‌ها: ${d.jumps.map((j) => `${num(j.from)} تا ${num(j.to)}`).join("، ")}` : ""}`}>
      <Arrow id={id} />
      <line x1={8} x2={W - 8} y1={y} y2={y} stroke="var(--color-ink)" strokeWidth="1.5" />
      {ticks.map((v) => <g key={v}><line x1={x(v)} x2={x(v)} y1={y - 5} y2={y + 5} stroke="var(--color-ink)" strokeWidth={v === 0 ? 2.5 : 1} /><text x={x(v)} y={y + 24} textAnchor="middle" fontSize="13" fontWeight={v === 0 ? 700 : 400} fill="var(--color-ink)">{num(v)}</text></g>)}
      {d.jumps.map((j, i) => { const a = x(j.from), b = x(j.to), h = Math.min(58, 22 + Math.abs(b - a) / 5); return <path key={i} d={`M${a} ${y - 7} Q${(a + b) / 2} ${y - 7 - h * 1.5} ${b} ${y - 8}`} fill="none" stroke="var(--tone)" strokeWidth="2" markerEnd={`url(#${id})`} />; })}
      {d.points.map((p, i) => <g key={i}><circle cx={x(p.x)} cy={y} r="5.5" fill="var(--tone)" stroke="#fff" strokeWidth="2" />{p.label ? <text x={x(p.x)} y={y - 13} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--color-ink)">{p.label}</text> : null}</g>)}
    </svg>
  );
}
function Plane({ d, id }: { d: Extract<DiagramData, { kind: "coordinate" }>; id: string }) {
  const S = 320, u = (S - 40) / (2 * d.size), c = S / 2, x = (v: number) => c + v * u, y = (v: number) => c - v * u;
  const ticks = Array.from({ length: 2 * d.size + 1 }, (_, i) => i - d.size);
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="mx-auto w-full max-w-80" role="img" aria-label={`دستگاه مختصات${d.points.map((p) => `، نقطه ${p.label ?? ""} (${num(p.x)} و ${num(p.y)})`).join("")}${d.vectors.map((v) => `، بردار از (${num(v.from[0])} و ${num(v.from[1])}) تا (${num(v.to[0])} و ${num(v.to[1])})`).join("")}`}>
      <Arrow id={id} />
      {ticks.map((t) => <g key={t} stroke="var(--color-line)" strokeWidth="1"><line x1={x(t)} x2={x(t)} y1={y(d.size)} y2={y(-d.size)} /><line y1={y(t)} y2={y(t)} x1={x(-d.size)} x2={x(d.size)} /></g>)}
      <g stroke="var(--color-ink)" strokeWidth="1.5"><line x1={8} x2={S - 8} y1={c} y2={c} /><line y1={8} y2={S - 8} x1={c} x2={c} /></g>
      {ticks.filter((t) => t && (d.size <= 8 || t % 2 === 0)).map((t) => <g key={t} fontSize="10" fill="var(--color-soft)"><text x={x(t)} y={c + 13} textAnchor="middle">{num(t)}</text><text x={c - 5} y={y(t) + 3.5} textAnchor="end">{num(t)}</text></g>)}
      {d.vectors.map((v, i) => <line key={i} x1={x(v.from[0])} y1={y(v.from[1])} x2={x(v.to[0])} y2={y(v.to[1])} stroke="var(--tone)" strokeWidth="2.5" markerEnd={`url(#${id})`} />)}
      {d.points.map((p, i) => <g key={i}><circle cx={x(p.x)} cy={y(p.y)} r="5" fill="var(--tone)" stroke="#fff" strokeWidth="2" />{p.label ? <text x={x(p.x) + 8} y={y(p.y) - 7} fontSize="13" fontWeight="700" fill="var(--color-ink)">{p.label}</text> : null}</g>)}
    </svg>
  );
}
