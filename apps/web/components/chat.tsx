"use client";

import { Loader2, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AnswerMarkdown } from "@/components/answer-markdown";
import { type DocumentItem, isReady } from "@/components/documents-sidebar";
import { Button } from "@/components/ui/button";
import { apiError } from "@/lib/api";
import { ask, type Citation, type Message } from "@/lib/chat";

const MAX_QUESTION = 2000;

type Props = {
  conversationId: string | null;
  reloadKey: number;
  documents: DocumentItem[] | null;
  scope: DocumentItem[];
  onClearScope: () => void;
  ensureConversation: (firstQuestion: string) => Promise<string | null>;
  onAsked: (conversationId: string, question: string) => void;
  onCite: (citation: Citation) => void;
};

function emptyHint(documents: DocumentItem[] | null) {
  if (documents === null) return "";
  if (documents.length === 0) return "Upload a document on the left to start asking questions.";
  if (!documents.some(isReady)) return "Your documents are still processing. You can ask once one is ready.";

  return "Ask a question about your documents.";
}

export function Chat({ conversationId, reloadKey, documents, scope, onClearScope, ensureConversation, onAsked, onCite }: Props) {
  const [messages, setMessages] = useState<Message[] | null>([]);
  const [pending, setPending] = useState<{ question: string; preview: string } | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const shown = useRef(conversationId);

  useEffect(() => {
    let current = true;

    shown.current = conversationId;
    setError("");

    if (!conversationId) return setMessages([]);

    setMessages(null);

    fetch(`/api/conversations/${conversationId}`)
      .then(async (res) => {
        if (!current) return;
        if (!res.ok) throw new Error(await apiError(res));

        setMessages((await res.json()).conversation.messages);
      })
      .catch((failure) => {
        if (!current) return;

        setMessages([]);
        setError(failure instanceof TypeError ? "Could not load this chat" : failure.message);
      });

    return () => {
      current = false;
    };
  }, [conversationId, reloadKey]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, pending]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();

    const question = draft.trim();

    if (!question || pending) return;

    setError("");
    setPending({ question, preview: "" });

    const id = conversationId ?? (await ensureConversation(question));

    if (!id) return setPending(null);

    try {
      const done = await ask(
        id,
        question,
        scope.map((doc) => doc.id),
        (text) => setPending((p) => p && { ...p, preview: p.preview + text }),
      );

      if (shown.current === id) {
        setMessages((list) => [...(list ?? []).filter((m) => m.id !== done.question.id && m.id !== done.answer.id), done.question, done.answer]);
      }

      setDraft("");
      onAsked(id, question);
    } catch (failure) {
      setError((failure as Error).message);
    }

    setPending(null);
  }

  return (
    <main className="flex min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
          {messages === null && (
            <p className="flex items-center justify-center gap-2 pt-24 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading chat…
            </p>
          )}

          {messages?.length === 0 && !pending && <p className="pt-24 text-center text-sm text-muted-foreground">{emptyHint(documents)}</p>}

          {messages?.map((message) =>
            message.role === "user" ? (
              <UserBubble key={message.id} text={message.content} />
            ) : (
              <AnswerMarkdown key={message.id} text={message.content} citations={message.citations} onCite={onCite} />
            ),
          )}

          {pending && (
            <>
              <UserBubble text={pending.question} />

              {pending.preview ? (
                <AnswerMarkdown text={pending.preview} citations={[]} />
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Searching your documents…
                </p>
              )}
            </>
          )}

          <div ref={bottom} />
        </div>
      </div>

      <form onSubmit={submit} className="mx-auto w-full max-w-3xl space-y-2 px-6 pb-6">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {scope.length ? (
            <>
              <span className="truncate">Searching only {scope.map((doc) => doc.name).join(", ")}</span>
              <Button type="button" size="xs" variant="link" onClick={onClearScope}>
                Search all
              </Button>
            </>
          ) : (
            "Searching all documents. Tick documents on the left to narrow it."
          )}
        </p>

        <div className="flex items-end gap-2 rounded-xl border p-2 focus-within:ring-2 focus-within:ring-ring/50">
          <textarea
            aria-label="Question"
            rows={2}
            maxLength={MAX_QUESTION}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }}
            placeholder="Ask about your documents…"
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none"
          />

          <Button type="submit" size="icon" aria-label="Send" disabled={!draft.trim() || !!pending}>
            {pending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </div>
      </form>
    </main>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl bg-muted px-4 py-2 text-sm whitespace-pre-wrap">{text}</p>
    </div>
  );
}
