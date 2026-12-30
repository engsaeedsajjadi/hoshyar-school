"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui";
import { ApiError, call } from "@/lib/client";

/** Creates (or continues) an attempt and opens it. */
export function StartButton({ body, children, ...p }: { body: Record<string, unknown> } & ButtonProps) {
  const router = useRouter(), [busy, setBusy] = useState(false);
  return <Button {...p} busy={busy} onClick={async () => { setBusy(true); try { const r = await call<{ attemptId: string }>("/assessments/start", { body }); router.push(`/attempt/${r.attemptId}`); } catch (e) { toast.error((e as ApiError).message); setBusy(false); } }}>{children}</Button>;
}
