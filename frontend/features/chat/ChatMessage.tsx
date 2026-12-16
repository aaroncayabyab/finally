// frontend/features/chat/ChatMessage.tsx
// One conversation row (03-UI-SPEC "Message list", CHATUI-01/03/04): an assistant row with the
// avatar mark, its text, receipts and timestamp, or a right-aligned user bubble that is pending,
// sent or failed. A failed bubble shows the error verbatim and, unless it was a 503, a Retry that
// is disabled while another request is pending. Text renders as plain React text with
// pre-wrap and overflow-wrap anywhere, never as HTML (T-03-18).
import { AlertCircle } from "lucide-react";

import { Button } from "@/components/Button";
import { type ChatItem, retryChat, useChatPending } from "@/lib/chat/chatStore";
import { cn } from "@/lib/cn";

import { AvatarMark } from "./AvatarMark";
import { ReceiptList } from "./Receipt";

const TEXT = "text-sm leading-[1.5] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]";

function Timestamp({
  item,
  time,
  className,
}: {
  item: ChatItem;
  time: string;
  className?: string;
}) {
  return (
    <time
      dateTime={item.message.created_at}
      className={cn("text-xs leading-4 text-ink-muted", className)}
    >
      {time}
    </time>
  );
}

function FailedLine({ item }: { item: ChatItem }) {
  const pending = useChatPending();
  return (
    <div className="flex max-w-[85%] items-center justify-end gap-1">
      <AlertCircle aria-hidden="true" className="size-4 shrink-0 text-down" />
      <p
        data-testid="chat-error"
        role="alert"
        className="text-xs leading-4 text-down [overflow-wrap:anywhere]"
      >
        {item.error}
      </p>
      {item.retryable && (
        <Button
          variant="text"
          data-testid="chat-retry"
          disabled={pending}
          onClick={() => void retryChat(item.id)}
        >
          Retry
        </Button>
      )}
    </div>
  );
}

/** Assistant row: a 16 px mark column, then the text, receipts and time. */
function AssistantMessage({ item, time }: MessageProps) {
  return (
    <div
      data-testid="chat-message"
      data-role="assistant"
      data-status={item.status}
      className="flex gap-2"
    >
      {/* The 2 px offset centers the 16 px mark on the first 21 px line of text. */}
      <span className="flex w-4 shrink-0 pt-0.5">
        <AvatarMark />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className={TEXT}>{item.message.content}</p>
        <ReceiptList actions={item.message.actions} className="mt-2" />
        <Timestamp item={item} time={time} className="mt-1" />
      </div>
    </div>
  );
}

/** User row: a right-aligned bubble, with its time when sent or its error when failed. */
function UserMessage({ item, time }: MessageProps) {
  const failed = item.status === "failed";
  return (
    <div
      data-testid="chat-message"
      data-role="user"
      data-status={item.status}
      className="flex flex-col items-end gap-1"
    >
      <p
        className={cn(
          TEXT,
          "max-w-[85%] rounded-lg rounded-br-sm border border-transparent bg-raised px-3 py-2",
          failed && "border-down",
        )}
      >
        {item.message.content}
      </p>
      {item.status === "sent" && <Timestamp item={item} time={time} />}
      {failed && item.error !== null && <FailedLine item={item} />}
    </div>
  );
}

/** `time` is the message's formatted timestamp (formatChatTime), shown once it is sent. */
type MessageProps = { item: ChatItem; time: string };

export function ChatMessage({ item, time }: MessageProps) {
  return item.message.role === "assistant" ? (
    <AssistantMessage item={item} time={time} />
  ) : (
    <UserMessage item={item} time={time} />
  );
}
