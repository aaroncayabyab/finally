// frontend/features/chat/ChatDrawer.tsx
// The chat below 1280 px (03-UI-SPEC "Layout", "Below 1280px: overlay drawer"): a native modal
// <dialog> on the right edge holding the one ChatPanel. showModal() traps focus and draws the
// shared scrim; Esc, the close button or a click on the scrim close it; opening focuses the
// textarea and closing returns focus to the header toggle. The panel stays mounted while closed
// (a closed dialog is neither rendered nor in the accessibility tree), so the draft and scroll
// position survive. Closing never touches a pending request: that lives in the chat store.
"use client";

import { X } from "lucide-react";
import { type MouseEvent, type SyntheticEvent, useEffect, useId, useRef } from "react";

import { IconButton } from "@/components/Button";
import { closeChatDrawer, focusChatToggle, useChatDrawerOpen } from "@/lib/chat/chatLayoutStore";
import { cn } from "@/lib/cn";

import { ChatPanel } from "./ChatPanel";

export function ChatDrawer() {
  const open = useChatDrawerOpen();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      inputRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
      focusChatToggle();
    }
  }, [open]);

  // Unmounted when the viewport grows past 1280 px: the docked panel takes over, closed.
  useEffect(() => () => closeChatDrawer(), []);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    // Esc: the drawer closes only through the store, so the native close is always prevented.
    event.preventDefault();
    closeChatDrawer();
  };

  const handleClose = () => {
    // A close we did not ask for (a browser can force-close after repeated Esc).
    if (open) closeChatDrawer();
  };

  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    // The panel fills the dialog, so the dialog itself is the target only on the scrim.
    if (event.target === event.currentTarget) closeChatDrawer();
  };

  return (
    <dialog
      ref={dialogRef}
      id="chat-drawer"
      data-testid="chat-drawer"
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClose={handleClose}
      onClick={handleClick}
      className={cn(
        "drawer-enter fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[360px]",
        "max-w-[calc(100vw-32px)] overflow-hidden rounded-l-lg border-l border-border bg-panel p-0",
        "text-ink",
      )}
    >
      <ChatPanel
        titleId={titleId}
        inputRef={inputRef}
        className="h-full w-full rounded-none border-0 lg:w-full"
        headerAction={
          <IconButton
            aria-label="Close FinAlly AI"
            data-testid="chat-close"
            icon={<X aria-hidden="true" />}
            onClick={closeChatDrawer}
          />
        }
      />
    </dialog>
  );
}
