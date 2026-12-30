import type { Metadata } from "next";
import { Page } from "@/components/student/nav";
import { ReportView } from "@/components/report-view";
import { PrintButton } from "@/components/print-button";
import { PageTitle } from "@/components/ui";
import { requireStudentPage } from "@/server/auth";
import { reportCard } from "@/server/services/reports";

export const metadata: Metadata = { title: "کارنامه" };
export default async function ReportPage() {
  const u = await requireStudentPage();
  return <Page><PageTitle title="کارنامه من" note="همه عددها از تمرین‌ها، آزمون‌ها و کلاس‌هایی که داشته‌ای شمرده شده است." action={<PrintButton />} /><ReportView report={await reportCard(u.studentId, u.gradeId)} linkExams /></Page>;
}
