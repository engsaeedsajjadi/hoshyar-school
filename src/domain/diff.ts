export type DiffLine = { kind: "same" | "add" | "del"; text: string };
/** Line difference by longest common subsequence. Prompts are at most a few hundred lines. */
export function diffLines(from: string, to: string): DiffLine[] {
  const a = from.split("\n"), b = to.split("\n");
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ kind: "same", text: a[i++] }); j++; }
    else if (j >= b.length || (i < a.length && L[i + 1][j] >= L[i][j + 1])) out.push({ kind: "del", text: a[i++] });
    else out.push({ kind: "add", text: b[j++] });
  }
  return out;
}
