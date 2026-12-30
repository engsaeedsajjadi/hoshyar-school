import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AttemptRunner } from "@/components/student/attempt";
import { Page } from "@/components/student/nav";
import { requireStudentPage } from "@/server/auth";
import { AppError } from "@/server/errors";
import { getAttempt } from "@/server/services/assessments";

export const metadata: Metadata = { title: "آزمون" };
export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireStudentPage(), { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const a = await getAttempt(u, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  return <Page className="max-w-3xl"><AttemptRunner key={a.id} initial={a} /></Page>;
}
