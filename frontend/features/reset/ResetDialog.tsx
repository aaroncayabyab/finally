// frontend/features/reset/ResetDialog.tsx
// The one destructive action (02-UI-SPEC "Reset dialog", UI-06): the account is reset only by the
// explicit "Reset account" confirm. Opening the dialog, Esc, the scrim and "Keep my account" never
// send POST /api/portfolio/reset (T-02-24). While the request is in flight both buttons are
// disabled and Esc is ignored; a failure keeps the dialog open with the error inline. The new
// selection after a reset is picked by the Workstation's SelectionSync when the lists change.
"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Dialog } from "@/components/Dialog";
import { resetAccount } from "@/lib/account/actions";
import { pushToast } from "@/lib/ui/toastStore";

export const RESET_TITLE = "Reset your account?";
export const RESET_BODY =
  "This erases all positions, trade history, portfolio history and chat, then restores " +
  "$10,000 in cash and the default watchlist. Live prices keep streaming.";
export const RESET_ERROR = "Reset failed. Your account was not changed. Try again.";
export const RESET_TOAST = "Account reset to $10,000";

export function ResetDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Synchronous guard: two clicks in one frame (before React disables the button) send one reset.
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Dismiss without resetting. Clears a previous failure so reopening starts clean. */
  const dismiss = () => {
    if (inFlight.current) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await resetAccount();
      onClose();
      pushToast("success", RESET_TOAST);
    } catch {
      setError(RESET_ERROR);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={dismiss}
      busy={busy}
      title={RESET_TITLE}
      testId="reset-dialog"
      initialFocusRef={cancelRef}
      footer={
        <>
          <Button
            ref={cancelRef}
            variant="ghost"
            data-testid="reset-cancel"
            disabled={busy}
            onClick={dismiss}
          >
            Keep my account
          </Button>
          <Button
            variant="destructive"
            data-testid="reset-confirm"
            loading={busy}
            loadingLabel="Resetting…"
            onClick={() => void confirm()}
          >
            Reset account
          </Button>
        </>
      }
    >
      <p className="text-sm leading-[1.5]">{RESET_BODY}</p>
      {error !== null && (
        <p role="alert" className="mt-4 text-sm leading-5 text-down">
          {error}
        </p>
      )}
    </Dialog>
  );
}
