// frontend/components/Toaster.tsx
// Toast stack (02-UI-SPEC Toast primitive): bottom center of the nearest positioned ancestor (the
// center column wrapper, plan 02-05), newest at the bottom. Text is clamped to two lines with the
// full text in `title`, and is rendered as React text only (T-02-09).
"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { useStore } from "zustand";

import { IconButton } from "@/components/Button";
import { cn } from "@/lib/cn";
import { dismissToast, type Toast, toastStore } from "@/lib/ui/toastStore";

function ToastItem({ toast }: { toast: Toast }) {
  const success = toast.kind === "success";
  const Icon = success ? CheckCircle2 : AlertCircle;
  const fullText = toast.detail ? `${toast.text}\n${toast.detail}` : toast.text;
  return (
    <div
      role="status"
      data-testid="toast"
      data-kind={toast.kind}
      title={fullText}
      className={cn(
        "toast-enter pointer-events-auto relative flex w-full max-w-[360px] items-start gap-2",
        "overflow-hidden rounded-md border border-border bg-overlay py-2 pr-2 pl-4 text-ink",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("absolute inset-y-0 left-0 w-1", success ? "bg-up" : "bg-down")}
      />
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 size-4 shrink-0", success ? "text-up" : "text-down")}
      />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm leading-5 break-words">{toast.text}</p>
        {toast.detail && (
          <p className="line-clamp-2 text-xs leading-4 break-words text-ink-muted">
            {toast.detail}
          </p>
        )}
      </div>
      <IconButton
        aria-label="Dismiss notification"
        icon={<X />}
        onClick={() => dismissToast(toast.id)}
      />
    </div>
  );
}

export function Toaster() {
  const toasts = useStore(toastStore, (s) => s.toasts);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-40 flex flex-col items-center gap-2 px-4">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
