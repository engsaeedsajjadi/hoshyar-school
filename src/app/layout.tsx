import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Providers } from "@/components/providers";
import { env } from "@/server/env";
import "./globals.css";

export const metadata: Metadata = { title: { default: "آموزیار هوشمند", template: "%s | آموزیار هوشمند" }, description: "هر دانش‌آموز، یک معلم هوشمند اختصاصی", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#1b3a7a", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // every page is personal and carries its own script nonce
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-white focus:p-3">رفتن به محتوای اصلی</a>
        {env().HOSHYAR_TEST_MODE ? <p role="alert" className="bg-bad px-4 py-1.5 text-center text-sm font-bold text-white">حالت آزمایشی خودکار: پاسخ معلم‌ها واقعی نیست و از یک سرور ساختگی می‌آید.</p> : null}
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
