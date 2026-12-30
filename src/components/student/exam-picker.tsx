"use client";
import { useState } from "react";
import { MosaicLegend, Tile } from "@/components/learn/mosaic";
import { Card, TabList, TabPanel, Tabs } from "@/components/ui";
import { fa } from "@/lib/utils";
import type { SubjectMap } from "@/server/services/student-home";
import { StartButton } from "./start-button";

const EXAMS = [{ kind: "weekly", title: "آزمون هفتگی", note: "از درس‌های این هفته، ۱۰ سؤال" }, { kind: "monthly", title: "آزمون ماهانه", note: "از درس‌های این ماه، ۱۵ سؤال" }, { kind: "school_mock", title: "شبیه امتحان مدرسه", note: "تا جایی که خوانده‌ای، ۲۰ سؤال" }, { kind: "comprehensive", title: "آزمون جامع", note: "از همه فصل‌ها، ۲۰ سؤال" }];
export function ExamPicker({ subjects, initial }: { subjects: { code: string; name: string; color: string; chapters: SubjectMap }[]; initial?: string }) {
  const [code, setCode] = useState(subjects.some((s) => s.code === initial) ? initial! : subjects[0]?.code);
  const s = subjects.find((x) => x.code === code);
  if (!s) return null;
  return (
    <div data-tone={s.color}><Tabs value={code} onValueChange={setCode}><TabList label="درس" items={subjects.map((x) => ({ value: x.code, label: x.name }))} />
      <TabPanel value={s.code} className="space-y-5">
        <section aria-label="آزمون‌ها" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{EXAMS.map((e) => <Card key={e.kind} className="flex flex-col p-4"><h3>{e.title}</h3><p className="mb-3 text-sm text-soft">{e.note}</p><StartButton size="sm" variant="tone" className="mt-auto self-start" body={{ subject: s.code, kind: e.kind }}>شروع</StartButton></Card>)}</section>
        <Card><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">فصل‌ها و مبحث‌ها</h2><MosaicLegend /></div>
          {s.chapters.map((c) => (
            <details key={c.id} className="group border-t border-line py-1"><summary className="flex min-h-12 cursor-pointer items-center gap-3 font-semibold"><span className="flex gap-0.5">{c.topics.map((t) => <Tile key={t.id} status={t.status} className="size-4.5" />)}</span><span className="min-w-0">{c.number ? `${fa(c.number)}. ` : ""}<bdi>{c.title}</bdi></span></summary>
              <ul className="mb-2 space-y-1 ps-2">{c.topics.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-paper"><span className="flex items-center gap-2"><Tile status={t.status} /><span>{t.title}{t.pageStart ? <span className="text-sm text-soft"> صفحه {fa(t.pageStart)}</span> : null}</span></span><span className="flex gap-2"><StartButton size="sm" variant="soft" body={{ subject: s.code, kind: "practice", topicId: t.id }}>تمرین</StartButton><StartButton size="sm" variant="outline" body={{ subject: s.code, kind: "session_quiz", topicId: t.id }}>آزمون کوتاه</StartButton></span></li>)}
                <li className="px-2 pt-1"><StartButton size="sm" variant="tone" body={{ subject: s.code, kind: "chapter", chapterId: c.id }}>آزمون پایان این فصل</StartButton></li></ul></details>
          ))}</Card>
      </TabPanel></Tabs></div>
  );
}
