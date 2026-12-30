import { Avatar, KHATAM } from "./learn/avatar";
/** The three teachers in front of a tiled wall. Tiles sit on a real khatam grid: star tiles touch at their points. */
export function AuthArt() {
  const tiles = Array.from({ length: 7 * 9 }, (_, i) => ({ x: (i % 7) * 94, y: Math.floor(i / 7) * 94, on: [9, 16, 17, 24, 31, 38, 39, 45, 52].includes(i) }));
  return (
    <aside aria-hidden className="relative hidden overflow-hidden bg-navy-deep lg:flex lg:flex-col lg:justify-end">
      <svg viewBox="0 0 660 850" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">{tiles.map((t, i) => <path key={i} d={KHATAM} transform={`translate(${t.x} ${t.y})`} fill={t.on ? "#0e9488" : "#1b3a7a"} fillOpacity={t.on ? 0.55 : 0.75} />)}</svg>
      <div className="relative bg-navy-deep/85 px-12 py-10 text-white"><div className="mb-5 flex gap-4"><span data-tone="blue"><Avatar kind="speech" className="size-24" /></span><span data-tone="teal"><Avatar kind="book" className="size-24" /></span><span data-tone="violet"><Avatar kind="math" className="size-24" /></span></div><p className="text-3xl leading-[1.6] font-extrabold">هر دانش‌آموز، یک معلم هوشمند اختصاصی</p><p className="mt-2 text-lg text-white/80">زبان انگلیسی، عربی و ریاضی پایه هفتم</p></div>
    </aside>
  );
}
