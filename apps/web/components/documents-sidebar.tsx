"use client";

import { FileText, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";

import { ConfirmDelete } from "@/components/confirm-delete";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiError } from "@/lib/api";
import { cn } from "@/lib/utils";

type Version = {
  id: string;
  versionNo: number;
  status: "processing" | "ready" | "failed";
  error: string | null;
  summary: string | null;
};

export type DocumentItem = { id: string; name: string; current: Version | null; pending: Version | null };

const EXTENSIONS = [".pdf", ".docx", ".txt", ".md"];
const MAX_BYTES = 20 * 1024 * 1024;
const POLL_MS = 2000;

export const isReady = (doc: DocumentItem) => doc.current?.status === "ready";

const extensionOf = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();

function fileProblem(file: File, extension?: string) {
  if (extension ? extensionOf(file.name) !== extension : !EXTENSIONS.includes(extensionOf(file.name))) {
    return `${file.name}: upload a ${extension ?? "PDF, DOCX, TXT or MD"} file`;
  }

  if (file.size > MAX_BYTES) return `${file.name} is larger than 20MB`;
}

type Props = {
  selected: string[];
  onToggle: (id: string) => void;
  onDocuments: (documents: DocumentItem[]) => void;
  onDeleted: () => void;
};

export function DocumentsSidebar({ selected, onToggle, onDocuments, onDeleted }: Props) {
  const [documents, setDocuments] = useState<DocumentItem[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/documents").catch(() => null);

    if (!res?.ok) return setError(await apiError(res));

    setDocuments((await res.json()).documents);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (documents) onDocuments(documents);
  }, [documents, onDocuments]);

  const processing = documents?.some((doc) => doc.current?.status === "processing" || doc.pending?.status === "processing");

  useEffect(() => {
    if (!processing) return;

    const timer = setInterval(load, POLL_MS);

    return () => clearInterval(timer);
  }, [processing, load]);

  async function send(url: string, file: File, extension?: string) {
    const problem = fileProblem(file, extension);

    if (problem) return setError(problem);

    const form = new FormData();

    form.append("file", file);

    const res = await fetch(url, { method: "POST", body: form }).catch(() => null);

    if (!res?.ok) setError(await apiError(res));
  }

  async function run(work: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    await work();
    await load();
    setBusy(false);
  }

  const upload = (files: File[]) =>
    run(async () => {
      for (const file of files) await send("/api/documents", file);
    });

  const replace = (doc: DocumentItem, file: File) => run(() => send(`/api/documents/${doc.id}/versions`, file, extensionOf(doc.name)));

  const remove = (doc: DocumentItem) =>
    run(async () => {
      const res = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" }).catch(() => null);

      if (!res?.ok) return setError(await apiError(res));

      onDeleted();
    });

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    upload([...event.dataTransfer.files]);
  }

  return (
    <section
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn("flex min-h-0 flex-1 flex-col gap-3 p-4", dragging && "bg-muted ring-2 ring-ring ring-inset")}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Documents</h2>

        <Button size="sm" variant="outline" disabled={busy} onClick={() => picker.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          Upload
        </Button>

        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={EXTENSIONS.join(",")}
          onChange={(event) => {
            upload([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {documents === null && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

        {documents?.length === 0 && (
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Drop a PDF, DOCX, TXT or MD file here, up to 20MB.
          </div>
        )}

        {documents?.map((doc) => (
          <DocumentRow
            key={doc.id}
            doc={doc}
            busy={busy}
            selected={selected.includes(doc.id)}
            onToggle={() => onToggle(doc.id)}
            onReplace={(file) => replace(doc, file)}
            onDelete={() => remove(doc)}
          />
        ))}
      </div>
    </section>
  );
}

function VersionStatus({ version, label }: { version: Version; label?: string }) {
  if (version.status === "processing") {
    return (
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        {label} Processing…
      </p>
    );
  }

  if (version.status === "failed") {
    return (
      <p className="text-xs text-destructive">
        {label} Failed: {version.error ?? "could not read this file"}
      </p>
    );
  }

  return null;
}

function DocumentRow({
  doc,
  busy,
  selected,
  onToggle,
  onReplace,
  onDelete,
}: {
  doc: DocumentItem;
  busy: boolean;
  selected: boolean;
  onToggle: () => void;
  onReplace: (file: File) => void;
  onDelete: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-1.5 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        {isReady(doc) ? (
          <input
            type="checkbox"
            aria-label={`Ask only about ${doc.name}`}
            title="Limit questions to the checked documents"
            checked={selected}
            onChange={onToggle}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
        ) : (
          <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        )}

        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={doc.name}>
          {doc.name}
        </p>

        {doc.current && <Badge variant="outline">v{doc.current.versionNo}</Badge>}
      </div>

      {doc.current && <VersionStatus version={doc.current} />}
      {doc.pending && <VersionStatus version={doc.pending} label={`v${doc.pending.versionNo}`} />}

      {doc.current?.summary && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">Summary</summary>
          <p className="mt-1 whitespace-pre-line">{doc.current.summary}</p>
        </details>
      )}

      <div className="flex justify-end gap-1">
        <Button
          size="xs"
          variant="ghost"
          disabled={busy || doc.pending?.status === "processing" || doc.current?.status === "processing"}
          onClick={() => picker.current?.click()}
        >
          <RefreshCw />
          Replace
        </Button>

        <input
          ref={picker}
          type="file"
          hidden
          accept={extensionOf(doc.name)}
          onChange={(event) => {
            const file = event.target.files?.[0];

            if (file) onReplace(file);

            event.target.value = "";
          }}
        />

        <ConfirmDelete
          title={`Delete ${doc.name}?`}
          description="This removes the file, every version, and its quoted snippets in past answers. It cannot be undone."
          onConfirm={onDelete}
          trigger={<Button size="xs" variant="ghost" disabled={busy} />}
        >
          <Trash2 />
          Delete
        </ConfirmDelete>
      </div>
    </div>
  );
}
