"use client";

import { useEffect, useState } from "react";

import { Chat } from "@/components/chat";
import { ConversationList } from "@/components/conversation-list";
import { type DocumentItem, DocumentsSidebar, isReady } from "@/components/documents-sidebar";
import { SourcePanel } from "@/components/source-panel";
import { apiError } from "@/lib/api";
import { type Citation, type Conversation, DEFAULT_TITLE } from "@/lib/chat";
import { cn } from "@/lib/utils";

const TITLE_LENGTH = 80;

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, init).catch(() => null);

  if (!res?.ok) throw new Error(await apiError(res));

  return res.status === 204 ? null : res.json();
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function Workspace() {
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [source, setSource] = useState<Citation | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const scope = documents?.filter((doc) => isReady(doc) && selected.includes(doc.id)) ?? [];

  useEffect(() => {
    call("/api/conversations")
      .then(({ conversations }) => {
        setConversations(conversations);
        setActiveId(conversations[0]?.id ?? null);
      })
      .catch((failure) => setError(failure.message));
  }, []);

  function select(id: string | null) {
    setActiveId(id);
    setSource(null);
  }

  async function run<T>(work: () => Promise<T>) {
    setError("");

    return work().catch((failure) => {
      setError(failure.message);

      return null;
    });
  }

  const create = (firstQuestion?: string) =>
    run(async () => {
      const init = firstQuestion ? json("POST", { title: firstQuestion.slice(0, TITLE_LENGTH) }) : { method: "POST" };
      const { conversation } = await call("/api/conversations", init);

      setConversations((list) => [conversation, ...(list ?? [])]);
      select(conversation.id);

      return conversation.id as string;
    });

  const rename = (id: string, title: string) =>
    run(async () => {
      const { conversation } = await call(`/api/conversations/${id}`, json("PATCH", { title }));

      setConversations((list) => list?.map((c) => (c.id === id ? conversation : c)) ?? null);
    });

  const remove = (id: string) =>
    run(async () => {
      await call(`/api/conversations/${id}`, { method: "DELETE" });

      const rest = conversations?.filter((c) => c.id !== id) ?? [];

      setConversations(rest);

      if (id === activeId) select(rest[0]?.id ?? null);
    });

  function asked(id: string, question: string) {
    if (conversations?.find((c) => c.id === id)?.title === DEFAULT_TITLE) rename(id, question.slice(0, TITLE_LENGTH));
  }

  return (
    <div className={cn("grid min-h-0 flex-1", source ? "grid-cols-[20rem_1fr_24rem]" : "grid-cols-[20rem_1fr]")}>
      <aside className="flex min-h-0 flex-col border-r">
        <ConversationList
          conversations={conversations}
          activeId={activeId}
          onSelect={select}
          onNew={() => create()}
          onRename={rename}
          onDelete={remove}
        />

        {error && (
          <p role="alert" className="px-4 pt-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <DocumentsSidebar
          selected={selected}
          onToggle={(id) => setSelected((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]))}
          onDocuments={setDocuments}
          onDeleted={() => {
            setSource(null);
            setReloadKey((key) => key + 1);
          }}
        />
      </aside>

      <Chat
        conversationId={activeId}
        reloadKey={reloadKey}
        documents={documents}
        scope={scope}
        onClearScope={() => setSelected([])}
        ensureConversation={create}
        onAsked={asked}
        onCite={setSource}
      />

      {source && <SourcePanel citation={source} onClose={() => setSource(null)} />}
    </div>
  );
}
