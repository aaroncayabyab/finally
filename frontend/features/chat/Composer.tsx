// frontend/features/chat/Composer.tsx
// The chat composer (03-UI-SPEC "Composer", CHATUI-02): an auto-growing textarea (40 to 120 px,
// then it scrolls) and the purple Send button. Enter sends and Shift+Enter breaks the line; Enter
// during IME composition or while a request is pending does nothing and keeps the text. Send is
// disabled for blank text, while pending, while history loads and while chat is unavailable, and
// never turns into a spinner (the log's loading row is the one progress signal). The store's
// synchronous guard stands behind these checks, so a double submit posts once (T-03-33).
"use client";

import { SendHorizontal } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/Button";
import {
  sendChat,
  useChatHistoryStatus,
  useChatPending,
  useChatUnavailable,
} from "@/lib/chat/chatStore";
import { cn } from "@/lib/cn";

/** The server's message cap (03-RESEARCH); maxLength counts UTF-16 units, so never looser. */
const MAX_LENGTH = 2000;
/** The counter appears from here (03-UI-SPEC "Composer"). */
const COUNTER_FROM = 1800;
const MIN_HEIGHT_PX = 40;
const MAX_HEIGHT_PX = 120;

const PLACEHOLDER = "Ask FinAlly or tell it to trade…";
const PLACEHOLDER_UNAVAILABLE = "Chat needs an OpenAI API key";

const count = (n: number): string => n.toLocaleString("en-US");

export function Composer({ inputRef }: { inputRef?: RefObject<HTMLTextAreaElement | null> }) {
  const pending = useChatPending();
  const history = useChatHistoryStatus();
  const unavailable = useChatUnavailable() !== null;
  const [text, setText] = useState("");
  const textarea = useRef<HTMLTextAreaElement | null>(null);

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null) => {
      textarea.current = el;
      if (inputRef) inputRef.current = el;
    },
    [inputRef],
  );

  // Grow with the content: reset to auto so the scroll height can shrink, then clamp.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (el === null) return;
    el.style.height = "auto";
    const height = Math.min(Math.max(el.scrollHeight, MIN_HEIGHT_PX), MAX_HEIGHT_PX);
    el.style.height = `${height}px`;
  }, [text]);

  const canSend = text.trim() !== "" && !pending && history !== "loading" && !unavailable;

  function send() {
    if (!canSend) return;
    const message = text;
    // Cleared before the request starts: the text now lives in the pending bubble.
    setText("");
    textarea.current?.focus();
    void sendChat(message);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // IME first: Enter confirms the composition and must never send.
    if (event.nativeEvent.isComposing) return;
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    send();
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex shrink-0 flex-col gap-1 border-t border-border bg-panel p-4"
    >
      <div className="flex items-end gap-2">
        <textarea
          ref={setRefs}
          data-testid="chat-input"
          aria-label="Message FinAlly"
          placeholder={unavailable ? PLACEHOLDER_UNAVAILABLE : PLACEHOLDER}
          disabled={unavailable}
          rows={1}
          maxLength={2000}
          enterKeyHint="send"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className={cn(
            "h-10 max-h-[120px] min-h-10 min-w-0 flex-1 resize-none overflow-y-auto rounded-md",
            "border border-border bg-raised px-3 py-2 text-sm leading-5 text-ink",
            "placeholder:text-ink-faint",
            "transition-[border-color,box-shadow] duration-(--motion-fast) ease-out",
            "enabled:hover:border-border-strong focus:border-primary focus:focus-glow",
            "disabled:cursor-not-allowed disabled:opacity-40",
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
      </div>
      <div className="flex items-center justify-between gap-2 text-xs leading-4 text-ink-muted">
        <span>Enter to send · Shift+Enter for a new line</span>
        {text.length >= COUNTER_FROM && (
          <span className={cn("shrink-0 tabular-nums", text.length >= MAX_LENGTH && "text-down")}>
            {count(text.length)} / {count(MAX_LENGTH)}
          </span>
        )}
      </div>
    </form>
  );
}
