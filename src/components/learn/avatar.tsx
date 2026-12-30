import { cn } from "@/lib/utils";

/** Eight-pointed star, the tile that Persian geometric patterns are built from. It is the shape of this product: teachers stand in front of one, and every topic is one. */
export const STAR = "M50 2 64.1 35.9 98 50 64.1 64.1 50 98 35.9 64.1 2 50 35.9 35.9ZM16.1 16.1 50 30 83.9 16.1 70 50 83.9 83.9 50 70 16.1 83.9 30 50Z";
export const KHATAM = "M50 3 63.8 16.8 83.2 16.8 83.2 36.2 97 50 83.2 63.8 83.2 83.2 63.8 83.2 50 97 36.2 83.2 16.8 83.2 16.8 63.8 3 50 16.8 36.2 16.8 16.8 36.2 16.8Z";

const SKIN = "#f1c9a5", INK = "#14233f";
const Face = ({ glasses }: { glasses?: boolean }) => (
  <g fill="none" stroke={INK} strokeLinecap="round" strokeWidth="1.8">
    <path d="M43.4 43.6v1.8M56.6 43.6v1.8" strokeWidth="3" /><path d="M45 52.5q5 4 10 0" />
    {glasses ? <><circle cx="43.4" cy="44.5" r="5" /><circle cx="56.6" cy="44.5" r="5" /><path d="M48.4 44h3.2" /></> : null}
  </g>
);
/** Original characters drawn for this product. */
export function Avatar({ kind, className }: { kind: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={cn("size-16 shrink-0", className)}>
      <path d={KHATAM} fill="var(--tone)" />
      <path d={KHATAM} fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.4" transform="translate(8 8) scale(.84)" />
      {kind === "speech" ? <>
        <path d="M27 84c1-14 10-20 23-20s22 6 23 20l-10 0-13 12-13-12Z" fill="#fff" />
        <path d="M31 47c0-14 8-22 19-22s19 8 19 22c0 9-2 15-6 20H37c-4-5-6-11-6-20Z" fill="var(--tone-ink)" />
        <ellipse cx="50" cy="46" rx="13.5" ry="15.5" fill={SKIN} /><path d="M36.500 42c3-9 24-9 27 0-6-4-21-4-27 0Z" fill="var(--tone-ink)" /><Face />
        <path d="M68 24h16a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-8l-6 5v-5h-2a4 4 0 0 1-4-4v-8a4 4 0 0 1 4-4Z" fill="#fff" /><path d="M70 30h12M70 34.500h7" stroke="var(--tone)" strokeWidth="2" strokeLinecap="round" />
      </> : kind === "book" ? <>
        <path d="M27 84c1-14 10-20 23-20s22 6 23 20l-10 0-13 12-13-12Z" fill="#fff" />
        <ellipse cx="50" cy="45" rx="14" ry="16" fill={SKIN} /><path d="M36 48c0 12 6 18 14 18s14-6 14-18c-3 4-7 5-14 5s-11-1-14-5Z" fill={INK} /><path d="M45 54.500q5 3.500 10 0" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M34 39c0-11 7-17 16-17s16 6 16 17c-9-4-23-4-32 0Z" fill={INK} /><path d="M43.400 43.600v1.8M56.600 43.600v1.8" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        <path d="M34 74c6-3 12-3 16 1 4-4 10-4 16-1v13c-6-3-12-3-16 1-4-4-10-4-16-1Z" fill="var(--tone-ink)" stroke="#fff" strokeWidth="1.500" /><path d="M50 75v13" stroke="#fff" strokeWidth="1.500" />
      </> : kind === "math" ? <>
        <path d="M27 84c1-14 10-20 23-20s22 6 23 20l-10 0-13 12-13-12Z" fill="#fff" />
        <ellipse cx="50" cy="45" rx="14" ry="16" fill={SKIN} /><path d="M35 40c0-3 0-5 1-7 6 2 22 2 28 0 1 2 1 4 1 7-8-3-22-3-30 0Z" fill={INK} />
        <path d="M33 34c0-10 8-14 17-14s17 4 17 14c-9 4-25 4-34 0Z" fill="var(--tone-ink)" /><Face glasses />
        <g stroke="var(--tone-ink)" strokeWidth="2.4" strokeLinecap="round"><path d="M40 78h8M44 74v8M54 78h8" /></g>
      </> : <>
        <path d={KHATAM} fill="#fff" transform="translate(26 26) scale(.48)" /><circle cx="50" cy="50" r="8" fill="var(--tone)" />
      </>}
    </svg>
  );
}
export function Logo({ className }: { className?: string }) {
  return <svg viewBox="0 0 100 100" aria-hidden className={cn("size-10 shrink-0", className)}><path d={KHATAM} fill="#1b3a7a" /><path d="M24 62c8-6 18-6 26 1 8-7 18-7 26-1V37c-8-6-18-6-26 1-8-7-18-7-26-1Z" fill="#fff" /><path d="M50 38v25" stroke="#1b3a7a" strokeWidth="3" /><circle cx="50" cy="24" r="5.500" fill="#3cc9bd" /></svg>;
}
