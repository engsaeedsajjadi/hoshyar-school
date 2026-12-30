import { Logo } from "@/components/learn/avatar";
import { AuthArt } from "@/components/auth-art";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <main id="main" className="flex flex-col justify-center px-5 py-10 sm:px-12"><div className="mx-auto w-full max-w-sm"><div className="mb-9 flex items-center gap-3"><Logo className="size-12" /><div><p className="text-xl leading-7 font-extrabold">آموزیار هوشمند</p><p className="text-sm text-soft" lang="en" dir="ltr">Hoshyar School</p></div></div>{children}</div></main>
      <AuthArt />
    </div>
  );
}
