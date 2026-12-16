// frontend/features/chat/ChatToggle.tsx
// The header's chat button below 1280 px (03-UI-SPEC "Header chat toggle"): a 32 px icon-only
// ghost button (44 px on coarse pointers) that opens the drawer. Its Sparkles icon is muted ink,
// not accent; while a reply is pending it becomes a spinner and its name says "(replying)"
// (CHATUI-02: waiting while the panel is hidden). It registers itself as the drawer's
// focus-return target. Hidden from 1280 px up, where the chat is docked.
"use client";

import { Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/Button";
import { openChatDrawer, registerChatToggle, useChatDrawerOpen } from "@/lib/chat/chatLayoutStore";
import { useChatPending } from "@/lib/chat/chatStore";

export function ChatToggle() {
  const open = useChatDrawerOpen();
  const pending = useChatPending();
  return (
    <Button
      ref={registerChatToggle}
      variant="ghost"
      data-testid="chat-toggle"
      aria-label={pending ? "Open FinAlly AI (replying)" : "Open FinAlly AI"}
      aria-expanded={open}
      aria-controls="chat-drawer"
      title="FinAlly AI"
      className="size-8 p-0 text-ink-muted enabled:hover:text-ink pointer-coarse:size-11 xl:hidden"
      icon={
        pending ? (
          <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Sparkles aria-hidden="true" />
        )
      }
      onClick={openChatDrawer}
    />
  );
}
