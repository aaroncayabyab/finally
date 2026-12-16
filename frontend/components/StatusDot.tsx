// frontend/components/StatusDot.tsx
// Connection pill (02-UI-SPEC "Connection status"). The label is always visible text, so state is
// never encoded by dot color alone (T-02-11); the pill is a polite live region, and its min-width
// fits the longest label so a state change never shifts the header.
import { cn } from "@/lib/cn";
import type { ConnStatus } from "@/lib/market/marketStore";

export const CONN_LABELS: Record<ConnStatus, string> = {
  connecting: "Connecting…",
  connected: "Live",
  reconnecting: "Reconnecting…",
  disconnected: "Offline · retrying",
};

const DOT_CLASSES: Record<ConnStatus, string> = {
  connecting: "bg-warn",
  connected: "bg-up animate-pulse-soft",
  reconnecting: "bg-warn",
  disconnected: "bg-down",
};

export function StatusDot({ status, className }: { status: ConnStatus; className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="connection-status"
      data-state={status}
      className={cn(
        "inline-flex h-6 min-w-[148px] shrink-0 items-center gap-2 rounded-full border border-border px-2",
        "text-xs leading-4 whitespace-nowrap text-ink",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT_CLASSES[status])} />
      <span>{CONN_LABELS[status]}</span>
    </div>
  );
}
