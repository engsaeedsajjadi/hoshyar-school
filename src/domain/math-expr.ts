/**
 * A tiny, safe arithmetic/algebra evaluator (no eval). It understands what a
 * grade 7 student types: Persian digits, ×, ÷, fractions, powers, roots,
 * implicit multiplication (3x, 2(a+1)) and simple LaTeX.
 */
import { toLatinDigits } from "./text";

const SUPERS: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9" };

export function normalizeMath(input: string): string {
  let s = toLatinDigits(input)
    .replace(/[\u200c\u200e\u200f\u2066-\u2069$]/g, "")
    .replace(/٫/g, ".").replace(/[٬]/g, "")
    .replace(/[−–—]/g, "-").replace(/[×·∙⋅]/g, "*").replace(/[÷∶]/g, "/")
    .replace(/\\(?:left|right|,|;|!)/g, "")
    .replace(/\\(?:times|cdot)/g, "*").replace(/\\div/g, "/").replace(/\\pi|π/g, "p")
    .replace(/[⁰¹²³⁴-⁹]+/g, (m) => "^" + m.split("").map((c) => SUPERS[c]).join(""));
  for (let i = 0; i < 5; i++) {
    s = s.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, "(($1)/($2))").replace(/\\sqrt\{([^{}]*)\}/g, "√($1)").replace(/\^\{([^{}]*)\}/g, "^($1)");
  }
  return s.replace(/\\sqrt/g, "√").replace(/\bsqrt/gi, "√").replace(/\s+/g, "").toLowerCase();
}

type Env = Record<string, number>;

class Parser {
  i = 0;
  constructor(private s: string, private env: Env) {}
  private peek() { return this.s[this.i]; }
  parse(): number {
    if (!this.s) throw new Error("empty");
    const v = this.sum();
    if (this.i !== this.s.length) throw new Error("unexpected " + this.peek());
    return v;
  }
  private sum(): number {
    let v = this.product();
    for (;;) {
      if (this.peek() === "+") { this.i++; v += this.product(); }
      else if (this.peek() === "-") { this.i++; v -= this.product(); }
      else return v;
    }
  }
  private product(): number {
    let v = this.unary();
    for (;;) {
      const c = this.peek();
      if (c === "*") { this.i++; v *= this.unary(); }
      else if (c === "/") { this.i++; v /= this.unary(); }
      else if (c !== undefined && /[0-9.a-z(√]/.test(c)) v *= this.power();
      else return v;
    }
  }
  private unary(): number {
    if (this.peek() === "-") { this.i++; return -this.unary(); }
    if (this.peek() === "+") { this.i++; return this.unary(); }
    return this.power();
  }
  private power(): number {
    const base = this.atom();
    if (this.peek() === "^") { this.i++; return Math.pow(base, this.unary()); }
    return base;
  }
  private atom(): number {
    const c = this.peek();
    if (c === "(") {
      this.i++;
      const v = this.sum();
      if (this.peek() !== ")") throw new Error("missing )");
      this.i++;
      return v;
    }
    if (c === "√") { this.i++; return Math.sqrt(this.atom()); }
    const num = /^\d+(\.\d+)?|^\.\d+/.exec(this.s.slice(this.i));
    if (num) { this.i += num[0].length; return Number(num[0]); }
    if (c && /[a-z]/.test(c)) {
      this.i++;
      if (c === "p" && !("p" in this.env)) return Math.PI;
      if (!(c in this.env)) throw new Error("unknown " + c);
      return this.env[c];
    }
    throw new Error("unexpected " + (c ?? "end"));
  }
}

export function evaluate(expr: string, env: Env = {}): number | null {
  try {
    const s = normalizeMath(expr);
    if (s.length > 200) return null;
    const v = new Parser(s, env).parse();
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= Math.max(tol, 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

const NUM = String.raw`\(*[+-]?\(*(?:\d+(?:\.\d+)?|\.\d+)\)*`;
const LITERAL = new RegExp(`^\\(*[+-]?${NUM}(?:/${NUM})?\\)*$`);
/**
 * Accepts "x = 5", "5 سانتی‌متر", "۱/۲" and "1 1/2" for a numeric answer.
 * A calculation such as "12-(-5)" is not an answer: otherwise copying the question would be right.
 */
export function parseNumericAnswer(input: string): number | null {
  const mixed = /^\s*([+-]?)(\d+)\s+(\d+)\s*\/\s*(\d+)\s*$/.exec(toLatinDigits(input).replace(/[−–—]/g, "-").replace(/\$/g, ""));
  if (mixed) return Number(mixed[4]) ? (mixed[1] === "-" ? -1 : 1) * (Number(mixed[2]) + Number(mixed[3]) / Number(mixed[4])) : null;
  const s = normalizeMath(input).replace(/^[a-z]=/, "").replace(/[\u0600-\u06ff]+[²³]?$/g, "").replace(/(?:cm|mm|m|km)(\^[23])?$/, "").replace(/°$/, "");
  return LITERAL.test(s) ? evaluate(s) : null;
}

export function sameNumber(input: string, expected: string, tolerance = 0): boolean {
  const a = parseNumericAnswer(input), b = evaluate(expected);
  return a !== null && b !== null && near(a, b, tolerance);
}

const SAMPLES = [1.37, -2.81, 3.19, 0.53, -4.67];

/** Two algebraic expressions are equal when they agree at several arbitrary points. */
export function sameExpression(input: string, expected: string): boolean {
  const strip = (s: string) => normalizeMath(s).replace(/^[a-z]=(?=.*[a-z])/, "");
  const a = strip(input), b = strip(expected);
  const vars = [...new Set((a + b).match(/[a-z]/g) ?? [])];
  return SAMPLES.every((base, k) => {
    const env: Env = {};
    vars.forEach((v, j) => (env[v] = base + 0.71 * j * (k % 2 ? -1 : 1)));
    const x = evaluate(a, env), y = evaluate(b, env);
    return x !== null && y !== null && near(x, y, 1e-7);
  });
}

export function sameNumberSet(input: string, expected: string[]): boolean {
  const parts = toLatinDigits(input).replace(/[{}\[\]]/g, "").split(/[,،;؛]|\s+و\s+|\s+/).filter(Boolean).map((p) => parseNumericAnswer(p));
  if (parts.some((p) => p === null)) return false;
  const got = [...new Set(parts as number[])].sort((a, b) => a - b);
  const want = expected.map((e) => evaluate(e)!).sort((a, b) => a - b);
  return got.length === want.length && got.every((v, i) => near(v, want[i], 0));
}

/** "(3, -2)" or "3,-2" or a column vector typed as [3 -2] */
export function samePoint(input: string, expected: [string, string]): boolean {
  const parts = toLatinDigits(input).replace(/[()\[\]{}]/g, " ").trim().split(/\s*[,،;؛]\s*|\s+/).filter(Boolean);
  return parts.length === 2 && sameNumber(parts[0], expected[0]) && sameNumber(parts[1], expected[1]);
}

const operations = (s: string) => (normalizeMath(s).replace(/^[a-z]=(?=.*[a-z])/, "").replace(/(\d|\))\*(?=[a-z(])/g, "$1").replace(/^-/, "").match(/[+\-*/(]/g) ?? []).length;
/** For "simplify": an equal expression with more steps left in it than the key is not finished. */
export const stillUnsimplified = (answer: string, expected: string, stem: string) =>
  operations(answer) > operations(expected) && [...stem.matchAll(/\$([^$]+)\$/g)].some((m) => sameExpression(m[1], expected));
