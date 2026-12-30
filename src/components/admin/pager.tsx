import Link from "next/link";
import { Button } from "@/components/ui";
import { fa } from "@/lib/utils";
export function Pager({ page, pages, query }: { page: number; pages: number; query: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const to = (p: number) => "?" + new URLSearchParams([...Object.entries(query).filter((e): e is [string, string] => !!e[1]), ["page", String(p)]]).toString();
  return <nav aria-label="صفحه‌ها" className="mt-4 flex items-center justify-center gap-3">{page > 1 ? <Button asChild size="sm" variant="outline"><Link href={to(page - 1)}>قبلی</Link></Button> : null}<span>صفحه {fa(page)} از {fa(pages)}</span>{page < pages ? <Button asChild size="sm" variant="outline"><Link href={to(page + 1)}>بعدی</Link></Button> : null}</nav>;
}
