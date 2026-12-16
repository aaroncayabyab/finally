// frontend/features/chat/AvatarMark.tsx
// The assistant's avatar mark (03-UI-SPEC "Color", accent reserved use 1): a lucide Sparkles in
// accent ink, 16 px beside the title, messages and loading row, 20 px as the empty-state icon.
// Always decorative; the surrounding text names the assistant.
import { Sparkles } from "lucide-react";

import { cn } from "@/lib/cn";

export function AvatarMark({ size = 16 }: { size?: 16 | 20 }) {
  return (
    <Sparkles
      aria-hidden="true"
      className={cn("shrink-0 text-accent", size === 20 ? "size-5" : "size-4")}
    />
  );
}
