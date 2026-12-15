"use client";

import { useEffect, useRef } from "react";

interface ResetDialogProps {
  open: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ResetDialog({ open, busy, error, onConfirm, onCancel }: ResetDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-[2px]" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-title"
        aria-describedby="reset-desc"
        data-testid="reset-dialog"
        onClick={(e) => e.stopPropagation()}
        className="w-[380px] border border-rule-strong bg-panel p-5 shadow-2xl shadow-black/50"
      >
        <h2 id="reset-title" className="w-semi text-[15px] font-semibold text-bright">
          Reset your account?
        </h2>
        <p id="reset-desc" className="mt-2 text-[13px] leading-relaxed text-text">
          This erases all positions, trades, portfolio history and chat, then restores $10,000 in cash and the default
          watchlist. It can&apos;t be undone.
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-[12px] text-down">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            data-testid="reset-cancel"
            className="rounded-sm border border-rule-strong px-3 py-1.5 text-[13px] text-text hover:bg-raised"
          >
            Keep my data
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            data-testid="reset-confirm"
            className="rounded-sm bg-down px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-down/85 disabled:opacity-50"
          >
            {busy ? "Resetting…" : "Reset account"}
          </button>
        </div>
      </div>
    </div>
  );
}
