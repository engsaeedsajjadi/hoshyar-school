import { GradeCard } from "@/components/admin/teaching";
import { Card, Empty, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { gradingQueue } from "@/server/services/question-bank";
export default async function GradingPage() {
  const list = await gradingQueue(await requirePage("grading.review"));
  return <><PageTitle title="تصحیح" note="پاسخ‌هایی که سامانه از نمره‌شان مطمئن نبود، و درخواست‌های بازبینی." />{list.length ? <div className="space-y-4">{list.map((a) => <GradeCard key={a.answerId} a={a} />)}</div> : <Card><Empty title="پاسخی منتظر تصحیح نیست" /></Card>}</>;
}
