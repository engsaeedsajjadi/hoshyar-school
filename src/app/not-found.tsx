import Link from "next/link";
import { Button, Empty } from "@/components/ui";
export default function NotFound() { return <main id="main" className="grid min-h-[70dvh] place-items-center"><Empty title="این صفحه پیدا نشد" action={<Button asChild><Link href="/">رفتن به خانه</Link></Button>}>شاید نشانی آن عوض شده یا اجازه دیدنش را نداری.</Empty></main>; }
