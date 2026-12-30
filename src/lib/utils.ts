import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { toPersianDigits } from "@/domain/text";
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
export const fa = (n: number | string | null | undefined, digits = 0) =>
  n === null || n === undefined || n === "" ? "—" : Number(n).toLocaleString("fa-IR", { maximumFractionDigits: digits });
/** Text with Persian digits, for years and codes that are not quantities: «۱۴۰۵-۱۴۰۶» */
export const faText = (s: string | null | undefined) => (s ? toPersianDigits(s) : "—");
