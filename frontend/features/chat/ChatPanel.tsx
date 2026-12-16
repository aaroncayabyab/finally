// frontend/features/chat/ChatPanel.tsx
// The AI chat panel (PLAN.md §10 "AI chat panel"; 03-UI-SPEC "Layout", "Message list",
// "Unavailable notice", "Composer"): the "FinAlly AI" panel with the avatar mark, whose body is
// the conversation log, the compact unavailable bar when a 503 arrives in an existing
// conversation, then the pinned composer. Layout (docked, rail, drawer) belongs to the caller.
"use client";

import { KeyRound, SendHorizontal } from "lucide-react";
import { type FormEvent, type ReactNode, type RefObject, useState } from "react";

import { Button } from "@/components/Button";
import { Panel } from "@/components/Panel";
import { sendChat, useChatItems, useChatPending, useChatUnavailable } from "@/lib/chat/chatStore";
import { cn } from "@/lib/cn";

import { AvatarMark } from "./AvatarMark";
import { MessageList, UNAVAILABLE_BODY } from "./MessageList";

export type ChatPanelProps = {
  headerAction?: ReactNode;
  /** Lets a parent move focus into the composer (expand, drawer open). */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  /** The heading id, for an outer element's aria-labelledby (the drawer). */
  titleId?: string;
  className?: string;
};

/** The 503 notice for an existing conversation, pinned between the log and the composer. */
function UnavailableBar() {
  return (
    <div
      data-testid="chat-unavailable"
      role="status"
      className="flex shrink-0 items-start gap-2 border-y border-border bg-overlay px-3 py-2"
    >
      <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-muted" />
      <p className="text-sm leading-[1.5] text-ink">{UNAVAILABLE_BODY}</p>
    </div>
  );
}

export function ChatPanel({ headerAction, inputRef, titleId, className }: ChatPanelProps) {
  const items = useChatItems();
  const pending = useChatPending();
  const unavailable = useChatUnavailable();
  const [text, setText] = useState("");
  const canSend = text.trim() !== "" && !pending;
  const showBar = unavailable !== null && items.some((it) => it.status === "sent");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    const message = text;
    setText("");
    void sendChat(message);
  }

  return (
    <Panel
      title="FinAlly AI"
      titleIcon={<AvatarMark />}
      titleId={titleId}
      flush
      testId="chat-panel"
      actions={headerAction}
      className={cn("h-full lg:w-[360px]", className)}
      bodyClassName="flex flex-col"
    >
      <MessageList />
      {showBar && <UnavailableBar />}
      <form onSubmit={submit} className="flex shrink-0 items-end gap-2 border-t border-border p-4">
        <textarea
          ref={inputRef}
          data-testid="chat-input"
          aria-label="Message FinAlly"
          placeholder="Ask FinAlly or tell it to trade…"
          rows={1}
          // The server's 2000-character cap; maxLength counts UTF-16 units, so never looser.
          maxLength={2000}
          enterKeyHint="send"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={cn(
            "max-h-[120px] min-h-10 min-w-0 flex-1 resize-none rounded-md border border-border",
            "bg-raised px-3 py-2 text-sm leading-5 text-ink placeholder:text-ink-faint",
            "transition-[border-color,box-shadow] duration-(--motion-fast) ease-out",
            "enabled:hover:border-border-strong focus:border-primary focus:focus-glow",
          )}
        />
        <Button
          type="submit"
          variant="submit"
          size="lg"
          data-testid="chat-send"
          aria-label="Send message"
          icon={<SendHorizontal aria-hidden="true" />}
          disabled={!canSend}
          className="w-24"
        >
          Send
        </Button>
      </form>
    </Panel>
  );
}
