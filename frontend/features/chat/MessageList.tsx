// frontend/features/chat/MessageList.tsx
// The conversation log (03-UI-SPEC "Message list", CHATUI-01/02/04). The role="log" element stays
// mounted in every state, so the live region exists before content arrives; the skeleton, history
// error, empty and unavailable states render inside it, above any local messages. Auto-scroll:
// the first history render jumps to the bottom, a send always scrolls there, and anything else
// arriving (a reply, the loading row, an error) scrolls only if the list was within 48 px of the
// bottom. Smooth unless reduced motion is on or the element cannot scroll smoothly.
"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { PanelState } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import {
  loadChatHistory,
  useChatHistoryStatus,
  useChatItems,
  useChatNow,
  useChatPending,
  useChatUnavailable,
} from "@/lib/chat/chatStore";
import { formatChatTime } from "@/lib/format";

import { AvatarMark } from "./AvatarMark";
import { ChatMessage } from "./ChatMessage";

/** 03-UI-SPEC Spacing Scale "2xl": how close to the bottom still counts as "at the bottom". */
const NEAR_BOTTOM_PX = 48;

export const UNAVAILABLE_HEADING = "AI chat needs an API key";
export const UNAVAILABLE_BODY =
  "Add OPENAI_API_KEY to the .env file in the project root, restart FinAlly, then reload this page. Trading, charts and the watchlist work without it.";
const EMPTY_BODY =
  "Ask about your portfolio, or tell FinAlly what to trade. Try “Buy 10 NVDA” or “Add PYPL to my watchlist.” Trades run right away, with no confirmation step.";

/** A panel state inside the log: it fills the free space and leaves room for messages below. */
const STATE_IN_LOG = "h-auto flex-1";

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function scrollToBottom(el: HTMLElement, smooth: boolean): void {
  const top = el.scrollHeight;
  if (smooth && typeof el.scrollTo === "function" && !prefersReducedMotion()) {
    el.scrollTo({ top, behavior: "smooth" });
  } else {
    el.scrollTop = top;
  }
}

function HistorySkeleton() {
  return (
    <>
      <div data-testid="chat-skeleton" aria-hidden="true" className="flex gap-2">
        <Skeleton className="size-4 shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <Skeleton className="h-4 w-[85%]" />
          <Skeleton className="h-4 w-[60%]" />
        </div>
      </div>
      <div data-testid="chat-skeleton" aria-hidden="true" className="flex justify-end">
        <Skeleton className="h-9 w-40 rounded-lg" />
      </div>
      <div data-testid="chat-skeleton" aria-hidden="true" className="flex gap-2">
        <Skeleton className="size-4 shrink-0" />
        <div className="flex-1">
          <Skeleton className="h-4 w-[70%]" />
        </div>
      </div>
    </>
  );
}

function LoadingRow() {
  return (
    <div data-testid="chat-loading" className="flex gap-2">
      <span className="flex w-4 shrink-0 pt-0.5">
        <AvatarMark />
      </span>
      <span className="flex items-center gap-2 text-sm leading-[1.5] text-ink-muted">
        <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        FinAlly is thinking…
      </span>
    </div>
  );
}

export function MessageList() {
  const items = useChatItems();
  const history = useChatHistoryStatus();
  const pending = useChatPending();
  const unavailable = useChatUnavailable();
  const now = useChatNow();

  const ref = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const settled = useRef(false);
  const lastId = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const last = items.at(-1);
    const userSent = last !== undefined && last.status === "pending" && last.id !== lastId.current;
    lastId.current = last?.id;
    if (!settled.current && (history === "ready" || history === "error")) {
      settled.current = true;
      scrollToBottom(el, false);
    } else if (userSent || nearBottom.current) {
      scrollToBottom(el, true);
    } else {
      return;
    }
    nearBottom.current = true;
  }, [items, pending, history]);

  function onScroll() {
    const el = ref.current;
    if (el === null) return;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }

  const hasConversation = items.some((it) => it.status === "sent");

  return (
    <div
      ref={ref}
      onScroll={onScroll}
      data-testid="chat-log"
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Conversation with FinAlly"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
    >
      {history === "loading" && <HistorySkeleton />}
      {history === "error" && (
        <PanelState
          testId="chat-history-error"
          heading="Couldn't load the conversation"
          body="Check that FinAlly is running, then retry."
          action={{ label: "Retry", onClick: () => void loadChatHistory() }}
          className={STATE_IN_LOG}
        />
      )}
      {unavailable !== null && !hasConversation && history !== "loading" && (
        <PanelState
          testId="chat-unavailable"
          icon={<KeyRound />}
          heading={UNAVAILABLE_HEADING}
          body={UNAVAILABLE_BODY}
          className={STATE_IN_LOG}
        />
      )}
      {unavailable === null && history === "ready" && items.length === 0 && (
        <PanelState
          testId="chat-empty"
          icon={<AvatarMark size={20} />}
          heading="Your AI trading copilot"
          body={EMPTY_BODY}
          className={STATE_IN_LOG}
        />
      )}
      {items.map((it) => (
        <ChatMessage key={it.id} item={it} time={formatChatTime(it.message.created_at, now)} />
      ))}
      {pending && <LoadingRow />}
    </div>
  );
}
