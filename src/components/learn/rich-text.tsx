"use client";
import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { languageRuns } from "@/domain/bidi";
import { cn } from "@/lib/utils";
import { Diagram } from "./diagram";

type Node = { type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[] };
/** Marks English and Arabic runs inside Persian text with their language and direction. */
function rehypeLanguages() {
  const walk = (n: Node) => {
    if (n.tagName === "code" || n.tagName === "pre" || String((n.properties?.className as string[] | undefined) ?? "").includes("katex")) return;
    n.children = n.children?.flatMap((c) => {
      if (c.type !== "text" || !c.value) { walk(c); return [c]; }
      const runs = languageRuns(c.value);
      return runs.length === 1 && runs[0].lang === "fa" ? [c] : runs.map((r): Node => (r.lang === "fa" ? { type: "text", value: r.text } : { type: "element", tagName: "span", properties: { lang: r.lang, dir: r.lang === "en" ? "ltr" : "rtl" }, children: [{ type: "text", value: r.text }] }));
    });
  };
  return (tree: Node) => walk(tree);
}
const components: Components = {
  // Links in model output are not followed: they could lead a child anywhere.
  a: ({ children }) => <span className="underline decoration-dotted">{children}</span>,
  img: () => null,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => (className === "language-diagram" ? <Diagram source={String(children)} /> : <code className={className}>{children}</code>),
  table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
};
/** Markdown, tables and formulas. Raw HTML is never rendered. */
export const RichText = React.memo(function RichText({ text, className, inline }: { text: string; className?: string; inline?: boolean }) {
  const body = (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false, trust: false, maxExpand: 200 }], rehypeLanguages]}
      components={inline ? { ...components, p: ({ children }) => <>{children}</> } : components}>{text}</ReactMarkdown>
  );
  return inline ? <span className={className}>{body}</span> : <div className={cn("prose-class min-w-0 break-words", className)}>{body}</div>;
});
