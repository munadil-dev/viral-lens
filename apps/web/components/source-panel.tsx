"use client";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Citation } from "@/lib/chat";

function pages(start: number | null, end: number | null) {
  if (start === null) return null;

  return end === null || end === start ? `Page ${start}` : `Pages ${start}–${end}`;
}

export function SourcePanel({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  return (
    <aside className="flex min-h-0 flex-col border-l">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Source [{citation.n}]</h2>

        <Button size="icon-sm" variant="ghost" aria-label="Close source" onClick={onClose}>
          <X />
        </Button>
      </div>

      {"removed" in citation ? (
        <p className="p-4 text-sm text-muted-foreground">Source deleted. Its document was removed, so this snippet is gone too.</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium break-words">{citation.name}</p>
            <p className="text-xs text-muted-foreground">
              {[pages(citation.pageStart, citation.pageEnd), citation.heading].filter(Boolean).join(" · ")}
            </p>
          </div>

          <p className="text-sm leading-relaxed whitespace-pre-wrap">{citation.text}</p>
        </div>
      )}
    </aside>
  );
}
