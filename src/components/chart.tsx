"use client";
import { useCallback, useId, useRef, useState } from "react";
import { formatShortDate } from "@/domain/calendar";
import { cn, fa } from "@/lib/utils";

const HEX: Record<string, string> = { blue: "#2563d6", teal: "#0e9488", violet: "#8347d9", amber: "#b0690c", navy: "#1b3a7a" };
export type Series = { name: string; color: string; points: { day: string; value: number }[] };

/** The drawing is as wide as its box on a narrow screen, so the text keeps its size instead of shrinking with the picture. */
function useChartWidth() {
  const [width, setWidth] = useState(640);
  const watch = useCallback((el: Element | null) => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => { if (e.contentRect.width) setWidth(Math.min(640, Math.round(e.contentRect.width))); });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [width, watch] as const;
}

/** Percent over time. Time runs left to right, one axis, crosshair, and the same numbers in a table. */
export function LineChart({ series, label, height = 220 }: { series: Series[]; label: string; height?: number }) {
  const days = [...new Set(series.flatMap((s) => s.points.map((p) => p.day)))].sort(), ref = useRef<SVGSVGElement>(null), [at, setAt] = useState<number | null>(null), tableId = useId(), [table, setTable] = useState(false);
  const [W, watch] = useChartWidth(), H = height, L = 40, R = 12, T = 12, B = 28;
  const t = (d: string) => new Date(d + "T12:00:00Z").getTime(), t0 = t(days[0] ?? "2026-01-01"), t1 = t(days[days.length - 1] ?? "2026-01-01");
  const x = (d: string) => (t1 === t0 ? (L + W - R) / 2 : L + ((t(d) - t0) / (t1 - t0)) * (W - L - R)), y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const value = (s: Series, day: string) => [...s.points].reverse().find((p) => p.day <= day)?.value ?? null;
  const move = (clientX: number) => { const b = ref.current!.getBoundingClientRect(), px = ((clientX - b.left) / b.width) * W; let best = 0; days.forEach((d, i) => { if (Math.abs(x(d) - px) < Math.abs(x(days[best]) - px)) best = i; }); setAt(best); };
  const day = at === null ? null : days[at];
  return (
    <figure ref={watch}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">{series.length > 1 ? series.map((s) => <span key={s.name} className="flex items-center gap-1.5"><span className="h-0.75 w-4 rounded" style={{ background: HEX[s.color] }} />{s.name}</span>) : null}<button type="button" className="ms-auto min-h-9 text-turq underline underline-offset-4" aria-expanded={table} aria-controls={tableId} onClick={() => setTable(!table)}>{table ? "نمودار" : "جدول"}</button></div>
      {table ? (
        <div id={tableId} className="max-h-64 overflow-auto"><table className="w-full text-sm [&_td]:border-t [&_td]:border-line [&_td]:py-1.5 [&_th]:text-start"><caption className="sr-only">{label}</caption><thead><tr><th>روز</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead><tbody>{[...days].reverse().map((d) => <tr key={d}><td>{formatShortDate(d + "T12:00:00Z")}</td>{series.map((s) => { const v = s.points.find((p) => p.day === d); return <td key={s.name}>{v ? `${fa(v.value)}٪` : "—"}</td>; })}</tr>)}</tbody></table></div>
      ) : (
        <div className="relative" dir="ltr">
          <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={label} tabIndex={0} onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
            onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setAt((a) => Math.max(0, Math.min(days.length - 1, (a ?? days.length) + (e.key === "ArrowRight" ? 1 : -1)))); } }}>
            {[0, 50, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-line)" /><text x={L - 7} y={y(v) + 4} textAnchor="end" fontSize="12" fill="var(--color-soft)">{fa(v)}٪</text></g>)}
            {days.length ? <><text x={x(days[0])} y={H - 7} fontSize="12" textAnchor={days.length > 1 ? "start" : "middle"} fill="var(--color-soft)">{formatShortDate(days[0] + "T12:00:00Z")}</text>{days.length > 1 ? <text x={W - R} y={H - 7} fontSize="12" textAnchor="end" fill="var(--color-soft)">{formatShortDate(days[days.length - 1] + "T12:00:00Z")}</text> : null}</> : null}
            {day ? <line x1={x(day)} x2={x(day)} y1={T} y2={H - B} stroke="var(--color-soft)" /> : null}
            {series.map((s) => <g key={s.name}><polyline points={s.points.map((p) => `${x(p.day)},${y(p.value)}`).join(" ")} fill="none" stroke={HEX[s.color]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />{s.points.length ? <circle cx={x(s.points[s.points.length - 1].day)} cy={y(s.points[s.points.length - 1].value)} r="4.5" fill={HEX[s.color]} stroke="#fff" strokeWidth="2" /> : null}</g>)}
          </svg>
          {day ? <div dir="rtl" className="pointer-events-none absolute top-1 z-10 min-w-32 -translate-x-1/2 rounded-lg border border-line bg-white px-3 py-2 text-sm shadow-md" style={{ left: `${Math.max(16, Math.min(84, (x(day) / W) * 100))}%` }}><p className="text-soft">{formatShortDate(day + "T12:00:00Z")}</p>{series.map((s) => { const v = value(s, day); return v === null ? null : <p key={s.name} className="flex items-center gap-2"><span className="h-0.75 w-3" style={{ background: HEX[s.color] }} /><b>{fa(v)}٪</b><span className="text-soft">{s.name}</span></p>; })}</div> : null}
        </div>
      )}
    </figure>
  );
}

/** Amount per day, one series. Every bar carries its own label for pointer, touch and keyboard. */
export function BarChart({ data, label, unit, limit, height = 180 }: { data: { day: string; value: number }[]; label: string; unit: string; limit?: { value: number; name: string }; height?: number }) {
  const [at, setAt] = useState<number | null>(null), [W, watch] = useChartWidth(), H = height, T = 14, B = 26, L = 8, top = Math.max(1, ...data.map((d) => d.value), limit?.value ?? 0);
  const slot = (W - 2 * L) / Math.max(1, data.length), w = Math.max(1, Math.min(26, slot - 2)), h = (v: number) => (v / top) * (H - T - B), cur = at === null ? null : data[at];
  return (
    <figure ref={watch} className="relative" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="group" aria-label={label}>
        <line x1={L} x2={W - L} y1={H - B} y2={H - B} stroke="var(--color-line)" />
        {limit ? <><line x1={L} x2={W - L} y1={H - B - h(limit.value)} y2={H - B - h(limit.value)} stroke="var(--color-bad)" /><text x={W - L} y={H - B - h(limit.value) - 4} textAnchor="end" fontSize="12" fill="var(--color-soft)" direction="rtl">{limit.name}</text></> : null}
        {data.map((d, i) => { const x = L + i * slot + (slot - w) / 2, bh = Math.max(d.value ? 2 : 0, h(d.value)), r = Math.min(4, bh, w / 2); return (
          <g key={d.day} tabIndex={data.length <= 31 ? 0 : undefined} role="img" aria-label={`${formatShortDate(d.day + "T12:00:00Z")}: ${fa(d.value)} ${unit}`} onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className="outline-none">
            <rect x={L + i * slot} y={T} width={slot} height={H - T - B} fill="transparent" /><path d={`M${x} ${H - B}v${-(bh - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${bh - r}Z`} fill="var(--tone)" opacity={at === null || at === i ? 1 : 0.45} />
          </g>); })}
        {data.length ? <><text x={L} y={H - 7} fontSize="12" fill="var(--color-soft)">{formatShortDate(data[0].day + "T12:00:00Z")}</text><text x={W - L} y={H - 7} fontSize="12" textAnchor="end" fill="var(--color-soft)">{formatShortDate(data[data.length - 1].day + "T12:00:00Z")}</text></> : null}
      </svg>
      <p dir="rtl" className={cn("text-sm text-soft", !cur && "invisible")} aria-hidden>{cur ? <><b className="text-ink">{fa(cur.value)} {unit}</b> در {formatShortDate(cur.day + "T12:00:00Z")}</> : "—"}</p>
    </figure>
  );
}
