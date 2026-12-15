import type { ConnectionState } from "@/lib/types";

const styles: Record<ConnectionState, { color: string; label: string }> = {
  connected: { color: "bg-up", label: "Live" },
  reconnecting: { color: "bg-accent pulse-dot", label: "Reconnecting" },
  disconnected: { color: "bg-down", label: "Disconnected" },
};

export default function ConnectionDot({ state }: { state: ConnectionState }) {
  const s = styles[state];
  return (
    <div className="flex items-center gap-1.5" title={`Price stream: ${s.label.toLowerCase()}`}>
      <span
        data-testid="connection-status"
        data-state={state}
        role="status"
        aria-label={`Price stream ${s.label.toLowerCase()}`}
        className={`inline-block h-2 w-2 rounded-full ${s.color}`}
      />
      <span className="w-cond text-[11px] text-dim">{s.label}</span>
    </div>
  );
}
