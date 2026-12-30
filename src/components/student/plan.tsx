import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Button } from "@/components/ui";
import { PLAN_LABELS } from "@/domain/plan";
import { fa } from "@/lib/utils";
import type { PlanRow } from "@/server/services/learning";
import { StartButton } from "./start-button";

/** Items are ticked by what the student really did, so there is nothing to tick by hand. */
export function PlanDay({ items }: { items: PlanRow[] }) {
  return (
    <ul className="divide-y divide-line">{items.map((i, k) => (
      <li key={k} data-tone={i.color} className="flex items-center gap-3 py-2.5">
        {i.done ? <CheckCircle2 className="size-6 shrink-0 text-good" aria-label="انجام شد" /> : <Circle className="size-6 shrink-0 text-tone" aria-label="انجام نشده" />}
        <div className="min-w-0 flex-1"><p className="font-semibold">{i.title}</p><p className="text-sm text-soft">{PLAN_LABELS[i.type]} {i.subjectName}، {fa(i.minutes)} دقیقه</p></div>
        {i.done ? null : i.type === "lesson" ? <Button asChild size="sm" variant="soft"><Link href={`/class/${i.subjectCode}?topic=${i.topicId}`}>کلاس</Link></Button> : <StartButton size="sm" variant="soft" body={i.type === "quiz" ? { subject: i.subjectCode, kind: "weekly" } : { subject: i.subjectCode, kind: "practice", topicId: i.topicId, count: i.type === "review" ? 3 : 5 }}>{i.type === "quiz" ? "آزمون" : i.type === "review" ? "مرور" : "تمرین"}</StartButton>}
      </li>))}</ul>
  );
}
