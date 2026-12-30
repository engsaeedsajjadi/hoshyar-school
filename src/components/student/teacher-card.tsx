import Link from "next/link";
import { Avatar } from "@/components/learn/avatar";
import { Badge, Bar, Button } from "@/components/ui";
import { relativeTime } from "@/domain/calendar";
import { LEVEL_LABELS } from "@/domain/mastery";
import { fa } from "@/lib/utils";
import type { TeacherCard } from "@/server/services/student-home";
import { StartButton } from "./start-button";

const STATUS = { placement: ["تعیین سطح نشده", "warn"], needs_work: ["نیازمند تمرین", "bad"], on_track: ["در مسیر", "good"], ready: ["آماده شروع", "neutral"] } as const;
export function TeacherCardView({ card: c }: { card: TeacherCard }) {
  const [label, tone] = STATUS[c.status], started = !!c.conversationId;
  return (
    <article data-tone={c.subject.color} className="flex flex-col rounded-2xl border border-line bg-white p-5">
      <div className="flex items-start gap-3"><Avatar kind={c.teacher?.avatar ?? "spark"} className="size-20" /><div className="min-w-0"><h2 className="text-xl">{c.subject.name}</h2><p className="text-soft">{c.teacher?.name ?? "بدون معلم"}</p><Badge tone={tone} className="mt-1">{label}</Badge></div></div>
      <div className="mt-4"><div className="mb-1 flex justify-between text-sm"><span>پیشرفت</span><b>{fa(c.progress)}٪</b></div><Bar value={c.progress} label={`پیشرفت ${c.subject.name}`} /></div>
      <dl className="mt-4 mb-5 grid grid-cols-2 gap-x-3 gap-y-2 text-sm [&_dd]:font-semibold [&_dt]:text-soft"><div><dt>آخرین جلسه</dt><dd>{c.lastSession ? relativeTime(c.lastSession) : "هنوز نبوده"}</dd></div><div><dt>تمرین‌ها</dt><dd>{fa(c.exercises)}</dd></div><div><dt>سطح</dt><dd>{LEVEL_LABELS[c.level]}</dd></div><div><dt>مبحث مسلط</dt><dd>{fa(c.mastered)} از {fa(c.topicCount)}</dd></div></dl>
      <div className="mt-auto space-y-2">
        {!c.placementDone ? <StartButton variant="tone" className="w-full" body={{ subject: c.subject.code, kind: "placement" }}>شروع تعیین سطح</StartButton>
          : <Button asChild variant="tone" className="w-full"><Link href={`/class/${c.subject.code}${started ? `?c=${c.conversationId}` : ""}`}>{started ? "ادامه کلاس" : "شروع کلاس"}</Link></Button>}
        {c.problemText ? <p className="text-sm text-warn">{c.problemText}</p> : c.topic && c.placementDone ? <p className="truncate text-sm text-soft">مبحث: {c.topic.title}</p> : null}
      </div>
    </article>
  );
}
