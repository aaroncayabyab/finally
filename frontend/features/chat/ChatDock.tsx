// frontend/features/chat/ChatDock.tsx
// The chat from 1280 px up (03-UI-SPEC "Layout", "Desktop"): the 360 px FinAlly AI panel with a
// collapse button, or the 48 px rail, by the persisted collapse flag. Collapse and expand are
// instant (no width animation: every center-column chart re-measures on resize). Focus moves only
// after the user toggles, never on the first paint: expanding focuses the textarea, collapsing
// focuses the expand button.
"use client";

import { PanelRightClose } from "lucide-react";
import { useEffect, useRef } from "react";

import { IconButton } from "@/components/Button";
import { setChatCollapsed, useChatCollapsed } from "@/lib/chat/chatLayoutStore";

import { ChatPanel } from "./ChatPanel";
import { ChatRail } from "./ChatRail";

export function ChatDock() {
  const collapsed = useChatCollapsed();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  // Set by a user toggle and consumed once the new layout has rendered.
  const focusAfterToggle = useRef(false);

  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    if (collapsed) expandRef.current?.focus();
    else inputRef.current?.focus();
  }, [collapsed]);

  const toggle = (next: boolean) => {
    focusAfterToggle.current = true;
    setChatCollapsed(next);
  };

  if (collapsed) return <ChatRail expandRef={expandRef} onExpand={() => toggle(false)} />;

  return (
    <ChatPanel
      className="w-[360px]"
      inputRef={inputRef}
      headerAction={
        <IconButton
          aria-label="Collapse FinAlly AI"
          data-testid="chat-collapse"
          icon={<PanelRightClose aria-hidden="true" />}
          onClick={() => toggle(true)}
        />
      }
    />
  );
}
