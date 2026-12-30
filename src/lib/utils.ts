import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
export const fa = (n: number | string | null | undefined, digits = 0) =>
  n === null || n === undefined || n === "" ? "—" : Number(n).toLocaleString("fa-IR", { maximumFractionDigits: digits });
