import type { MasteryStatus } from "@/domain/mastery";
import { MASTERY_LABELS } from "@/domain/mastery";
import { cn, fa } from "@/lib/utils";
import { KHATAM } from "./avatar";

/** Each topic is a tile. Full colour: mastered. Half: learning. Hollow with a dot: needs work. Outline: not started. */
export function Tile({ status, className }: { status: MasteryStatus; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={cn("size-6", className)}>
      <path d={KHATAM} fill={status === "mastered" ? "var(--tone)" : status === "not_started" ? "#fff" : "var(--tone-soft)"} stroke={status === "not_started" ? "#b8c4d3" : "var(--tone)"} strokeWidth="6" />
      {status === "learning" ? <path d="M50 3 63.8 16.8 83.2 16.8 83.2 36.2 97 50 83.2 63.8 83.2 83.2 63.8 83.2 50 97Z" fill="var(--tone)" /> : null}
      {status === "weak" ? <circle cx="50" cy="50" r="15" fill="var(--color-bad)" /> : null}
      {status === "mastered" ? <path d="M32 51 45 64 69 38" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  );
}
export function Mosaic({ statuses, className }: { statuses: MasteryStatus[]; className?: string }) {
  const n = (s: MasteryStatus) => statuses.filter((x) => x === s).length;
  return <div role="img" aria-label={`${fa(n("mastered"))} مبحث مسلط، ${fa(n("learning"))} در حال یادگیری، ${fa(n("weak"))} نیازمند تمرین، از ${fa(statuses.length)} مبحث`} className={cn("flex flex-wrap gap-1", className)}>{statuses.map((s, i) => <Tile key={i} status={s} className="size-5" />)}</div>;
}
export const MosaicLegend = () => <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-soft">{(["mastered", "learning", "weak", "not_started"] as const).map((s) => <li key={s} className="flex items-center gap-1.5"><Tile status={s} className="size-4.5" />{MASTERY_LABELS[s]}</li>)}</ul>;
