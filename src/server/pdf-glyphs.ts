/**
 * Every letter of a PDF page with its own place.
 *
 * The ready-made text of the PDF library turns the pieces of right-to-left text
 * around as strings. Joined letters («لا», «شر») then come out in the wrong
 * order and vowel marks that are drawn separately lose their letter. The drawing
 * instructions keep each printed shape with its letters in the right order.
 */
import type { Glyph, Rule, Hook } from "@/domain/page-layout";

type M = [number, number, number, number, number, number];
const mul = (a: M, b: ArrayLike<number>): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
type State = { ctm: M; font: string; size: number; scale: number; char: number; word: number; lead: number; rise: number };
type Drawn = { unicode?: string; width?: number; isSpace?: boolean };
type Page = { getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>; commonObjs: { has(id: string): boolean; get(id: string): unknown } };

export async function pageGlyphs(page: Page, OPS: Record<string, number>): Promise<{ glyphs: Glyph[]; rules: Rule[]; hooks: Hook[] }> {
  const list = await page.getOperatorList(), glyphs: Glyph[] = [], rules: Rule[] = [], hooks: Hook[] = [], stack: State[] = [], matrices = new Map<string, number>();
  const unit = (id: string) => { let u = matrices.get(id); if (u === undefined) { const f = page.commonObjs.has(id) ? (page.commonObjs.get(id) as { fontMatrix?: number[] } | null) : null; matrices.set(id, (u = f?.fontMatrix?.[0] || 0.001)); } return u; };
  let s: State = { ctm: [1, 0, 0, 1, 0, 0], font: "", size: 1, scale: 1, char: 0, word: 0, lead: 0, rise: 0 }, tm: M = [1, 0, 0, 1, 0, 0], x = 0, y = 0, lx = 0, ly = 0, run = 0;
  const move = (dx: number, dy: number) => { x = lx += dx; y = ly += dy; };
  for (let i = 0; i < list.fnArray.length; i++) {
    const f = list.fnArray[i], a = list.argsArray[i] as never as number[] & unknown[];
    if (f === OPS.save) stack.push({ ...s });
    else if (f === OPS.restore) s = stack.pop() ?? s;
    else if (f === OPS.transform) s.ctm = mul(s.ctm, a);
    else if (f === OPS.paintFormXObjectBegin) { stack.push({ ...s }); if (a?.[0]) s.ctm = mul(s.ctm, a[0] as never); }
    else if (f === OPS.paintFormXObjectEnd) s = stack.pop() ?? s;
    else if (f === OPS.beginText) { tm = [1, 0, 0, 1, 0, 0]; x = y = lx = ly = 0; }
    else if (f === OPS.setFont) { s.font = a[0] as never as string; s.size = a[1]; }
    else if (f === OPS.setGState) { for (const [k, v] of a[0] as never as [string, unknown][]) if (k === "Font") [s.font, s.size] = v as [string, number]; }
    else if (f === OPS.setTextMatrix) { const m = (a[0] as never as ArrayLike<number>)?.[5] === undefined ? a : (a[0] as never as ArrayLike<number>); tm = [m[0], m[1], m[2], m[3], m[4], m[5]]; x = y = lx = ly = 0; }
    else if (f === OPS.moveText) move(a[0], a[1]);
    else if (f === OPS.setLeadingMoveText) { s.lead = a[1]; move(a[0], a[1]); }
    else if (f === OPS.setLeading) s.lead = -a[0];
    else if (f === OPS.nextLine) move(0, s.lead);
    else if (f === OPS.setCharSpacing) s.char = a[0];
    else if (f === OPS.setWordSpacing) s.word = a[0];
    else if (f === OPS.setHScale) s.scale = a[0] / 100;
    else if (f === OPS.setTextRise) s.rise = a[0];
    else if (f === OPS.showText) {
      const u = unit(s.font), m = mul(s.ctm, tm), dir = s.size < 0 ? -1 : 1, em = Math.abs(s.size), size = Math.hypot(m[2], m[3]) * em, wide = Math.hypot(m[0], m[1]), angle = (Math.atan2(m[1] * dir, m[0] * dir) * 180) / Math.PI, turn = Math.round(angle / 90) * 90, tilt = Math.round((angle - turn) * 10) / 10;
      run++;
      for (const g of a[0] as never as (Drawn | number)[]) {
        if (typeof g === "number") { x -= ((g * s.size) / 1000) * s.scale; continue; }
        const w = (g.width ?? 0) * s.size * u * s.scale, t = m[0] * x + m[2] * (y + s.rise) + m[4], v = m[1] * x + m[3] * (y + s.rise) + m[5];
        if (g.unicode) glyphs.push({ s: g.unicode, x: t, y: v, w: Math.abs(w) * wide, size, turn, run, font: s.font, ...(Math.abs(tilt) > 0.2 ? { tilt } : {}) });
        x += w + ((g.isSpace ? s.word : 0) + s.char) * s.scale;
      }
    } else if (f === OPS.constructPath) {
      // Short level lines are the bars of fractions; one that begins at the top of a steep stroke is the roof of a root sign.
      const box = a[2] as never as ArrayLike<number> | null;
      if (a[0] !== OPS.endPath && box && box.length >= 4 && Number.isFinite(box[0])) {
        const p = (px: number, py: number) => [s.ctm[0] * px + s.ctm[2] * py + s.ctm[4], s.ctm[1] * px + s.ctm[3] * py + s.ctm[5]], [x0, y0] = p(box[0], box[1]), [x1, y1] = p(box[2], box[3]);
        if (Math.abs(y1 - y0) < 1.6 && Math.abs(x1 - x0) > 2.5 && Math.abs(x1 - x0) < 90) rules.push({ x: Math.min(x0, x1), w: Math.abs(x1 - x0), y: (y0 + y1) / 2 });
        else if (Math.abs(x1 - x0) > 0.8 && Math.abs(x1 - x0) < 8 && Math.abs(y1 - y0) > 5 && Math.abs(y1 - y0) < 40) hooks.push({ x: Math.max(x0, x1), top: Math.max(y0, y1), bottom: Math.min(y0, y1) });
      }
    }
  }
  return { glyphs, rules, hooks };
}
