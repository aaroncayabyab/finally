// frontend/features/chat/ChatPanel.tsx
// The AI chat panel (PLAN.md §10 "AI chat panel"; 03-UI-SPEC "Layout", "Message list",
// "Unavailable notice", "Composer"): the "FinAlly AI" panel with the avatar mark, whose body is
// the conversation log, the compact unavailable bar when a 503 arrives in an existing
// conversation, then the pinned composer. Layout (docked, rail, drawer) belongs to the caller.
"use client";

import { KeyRound } from "lucide-react";
import type { ReactNode, RefObject } from "react";

import { Panel } from "@/components/Panel";
import { useChatItems, useChatUnavailable } from "@/lib/chat/chatStore";
import { cn } from "@/lib/cn";

import { AvatarMark } from "./AvatarMark";
import { Composer } from "./Composer";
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
  const unavailable = useChatUnavailable();
  const showBar = unavailable !== null && items.some((it) => it.status === "sent");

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
      <Composer inputRef={inputRef} />
    </Panel>
  );
}
