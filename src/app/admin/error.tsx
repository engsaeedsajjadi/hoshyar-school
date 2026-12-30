"use client";
import { Button, Empty } from "@/components/ui";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) { return <main id="main" className="grid min-h-[60dvh] place-items-center"><Empty title="این بخش باز نشد" action={<Button onClick={reset}>دوباره امتحان کن</Button>}>اگر چند بار تکرار شد، به مدیر سامانه خبر بده.</Empty></main>; }
