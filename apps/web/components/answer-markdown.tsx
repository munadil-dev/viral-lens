"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import type { Citation } from "@/lib/chat";
import { cn } from "@/lib/utils";

const CITE_HREF = /^#cite-(\d+)$/;

type Props = { text: string; citations: Citation[]; onCite?: (citation: Citation) => void };

export function AnswerMarkdown({ text, citations, onCite }: Props) {
  const components: Components = {
    a: ({ href, children }) => {
      const n = Number(href?.match(CITE_HREF)?.[1]);
      const citation = citations.find((c) => c.n === n);

      if (!n) return <>{children}</>;

      if (!citation || !onCite) return <span className="text-xs text-muted-foreground">[{n}]</span>;

      const removed = "removed" in citation;

      return (
        <button
          type="button"
          onClick={() => onCite(citation)}
          title={removed ? "Source deleted" : citation.name}
          aria-label={`Source ${n}: ${removed ? "deleted" : citation.name}`}
          className={cn(
            "mx-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 align-text-top text-[0.7rem] font-medium",
            removed ? "bg-muted text-muted-foreground line-through" : "bg-primary/10 text-primary hover:bg-primary/20",
          )}
        >
          {n}
        </button>
      );
    },
  };

  return (
    <div className="markdown text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={["img"]}
        unwrapDisallowed
        urlTransform={(url) => (CITE_HREF.test(url) ? url : "")}
        components={components}
      >
        {text.replace(/\[(\d+)\]/g, "[$1](#cite-$1)")}
      </ReactMarkdown>
    </div>
  );
}
