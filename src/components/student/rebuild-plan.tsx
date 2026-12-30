"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui";
import { ApiError, call } from "@/lib/client";
export function RebuildPlan() {
  const router = useRouter(), [busy, setBusy] = useState(false);
  return <Button variant="outline" busy={busy} onClick={async () => { setBusy(true); try { await call("/student/learning-plan", { method: "POST" }); router.refresh(); toast.success("برنامه تازه شد."); } catch (e) { toast.error((e as ApiError).message); } finally { setBusy(false); } }}><RefreshCw aria-hidden />ساختن دوباره برنامه</Button>;
}
