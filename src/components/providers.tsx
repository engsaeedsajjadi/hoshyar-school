"use client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Direction } from "radix-ui";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return <Direction.Provider dir="rtl"><QueryClientProvider client={client}>{children}<Toaster dir="rtl" position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-sans)" } }} /></QueryClientProvider></Direction.Provider>;
}
