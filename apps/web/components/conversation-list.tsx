"use client";

import { MessageSquare, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmDelete } from "@/components/confirm-delete";
import { Button } from "@/components/ui/button";
import type { Conversation } from "@/lib/chat";
import { cn } from "@/lib/utils";

type Props = {
  conversations: Conversation[] | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
};

export function ConversationList({ conversations, activeId, onSelect, onNew, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);

  function finishRename(conversation: Conversation, value: string) {
    setEditing(null);

    const title = value.trim();

    if (title && title !== conversation.title) onRename(conversation.id, title);
  }

  return (
    <section className="flex max-h-[40%] min-h-0 flex-col gap-2 border-b p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Chats</h2>

        <Button size="sm" variant="outline" onClick={onNew}>
          <Plus />
          New chat
        </Button>
      </div>

      <ul className="min-h-0 space-y-0.5 overflow-y-auto">
        {conversations === null && <li className="text-sm text-muted-foreground">Loading…</li>}
        {conversations?.length === 0 && <li className="text-sm text-muted-foreground">No chats yet.</li>}

        {conversations?.map((conversation) => (
          <li
            key={conversation.id}
            className={cn("group flex items-center gap-1 rounded-md pr-1 hover:bg-muted", conversation.id === activeId && "bg-muted")}
          >
            {editing === conversation.id ? (
              <input
                autoFocus
                aria-label="Chat title"
                defaultValue={conversation.title}
                maxLength={200}
                className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-sm"
                onBlur={(event) => finishRename(conversation, event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => onSelect(conversation.id)}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm"
              >
                <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{conversation.title}</span>
              </button>
            )}

            <div className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <Button size="icon-xs" variant="ghost" aria-label={`Rename ${conversation.title}`} onClick={() => setEditing(conversation.id)}>
                <Pencil />
              </Button>

              <ConfirmDelete
                title={`Delete "${conversation.title}"?`}
                description="This removes the chat and all of its messages. It cannot be undone."
                onConfirm={() => onDelete(conversation.id)}
                trigger={<Button size="icon-xs" variant="ghost" aria-label={`Delete ${conversation.title}`} />}
              >
                <Trash2 />
              </ConfirmDelete>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
