// frontend/components/Dialog.tsx
// Modal dialog on the native <dialog> element (02-UI-SPEC Dialog primitive): showModal() traps
// focus and draws the scrim, Esc dismisses like the dismiss button unless a request is in flight,
// and focus returns explicitly to the element that opened it (RESEARCH A7), so jsdom and every
// browser agree. Refs are read and written only in effects and event handlers.
"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject, type SyntheticEvent } from "react";

import { cn } from "@/lib/cn";

export type DialogProps = {
  open: boolean;
  /** Called on Esc and whenever the caller should close the dialog. */
  onClose: () => void;
  /** While true, Esc is ignored (the request is in flight). */
  busy?: boolean;
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  testId?: string;
  /** The element focused when the dialog opens (the safe choice for destructive dialogs). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
};

export function Dialog({
  open,
  onClose,
  busy = false,
  title,
  children,
  footer,
  testId,
  initialFocusRef,
  className,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        const active = document.activeElement;
        returnFocusRef.current = active instanceof HTMLElement ? active : null;
        dialog.showModal();
      }
      initialFocusRef?.current?.focus();
    } else if (dialog.open) {
      dialog.close();
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    }
  }, [open, initialFocusRef]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    // Esc: the dialog closes only through `open`, so the native close is always prevented.
    event.preventDefault();
    if (!busy) onClose();
  };

  const handleClose = () => {
    // A close we did not ask for (a browser can force-close after repeated Esc): keep the
    // element in step with `open`, reopening while busy.
    if (!open) return;
    if (busy) dialogRef.current?.showModal();
    else onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={handleCancel}
      onClose={handleClose}
      className={cn(
        "dialog-enter m-auto w-[400px] max-w-[calc(100vw-32px)] rounded-lg border border-border",
        "bg-panel p-6 text-ink",
        className,
      )}
    >
      <h2 id={titleId} className="text-xl leading-7 font-semibold">
        {title}
      </h2>
      {children != null && <div className="mt-2 text-sm leading-[1.5]">{children}</div>}
      {footer != null && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
    </dialog>
  );
}
