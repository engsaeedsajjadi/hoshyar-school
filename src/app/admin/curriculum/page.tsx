import { CurriculumEditor } from "@/components/admin/curriculum";
import { PageTitle } from "@/components/ui";
import { requirePage } from "@/server/auth";
import { outline } from "@/server/services/curriculum";
export default async function CurriculumPage() {
  await requirePage("curriculum.manage");
  return <><PageTitle title="درس‌ها و مبحث‌ها" note="ترتیب مبحث‌ها همان ترتیب تدریس معلم هوشمند است." /><CurriculumEditor subjects={await outline()} /></>;
}
