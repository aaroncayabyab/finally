// frontend/features/chat/ChatRail.tsx
// The collapsed chat at 1280 px and up (03-UI-SPEC "Layout", "Collapsed rail"): a 48 px panel-
// colored strip with the expand button, the avatar mark and, while a reply is pending, a muted
// spinner announced as "FinAlly is replying" (CHATUI-02: waiting while the panel is hidden).
"use client";

import { Loader2, PanelRightOpen } from "lucide-react";
import type { Ref } from "react";

import { IconButton } from "@/components/Button";
import { useChatPending } from "@/lib/chat/chatStore";

import { AvatarMark } from "./AvatarMark";

export type ChatRailProps = {
  onExpand: () => void;
  /** The expand button, focused after a user collapse. */
  expandRef?: Ref<HTMLButtonElement>;
};

export function ChatRail({ onExpand, expandRef }: ChatRailProps) {
  const pending = useChatPending();
  return (
    <div
      data-testid="chat-rail"
      className="flex h-full w-12 flex-col items-center gap-2 rounded-lg border border-border bg-panel pt-2"
    >
      <IconButton
        ref={expandRef}
        aria-label="Expand FinAlly AI"
        data-testid="chat-expand"
        icon={<PanelRightOpen aria-hidden="true" />}
        onClick={onExpand}
      />
      <AvatarMark />
      {pending && (
        <span role="status" aria-label="FinAlly is replying" className="flex">
          <Loader2
            aria-hidden="true"
            className="size-4 animate-spin text-ink-muted motion-reduce:animate-none"
          />
        </span>
      )}
    </div>
  );
}
