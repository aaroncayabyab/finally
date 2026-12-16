// frontend/components/feedback.test.tsx
// Toast queue bounds and auto-dismiss, the connection pill labels and the native dialog's focus
// handling and busy Esc guard (02-UI-SPEC Primitives and UI Considerations).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_TOASTS,
  TOAST_MS,
  _resetToastsForTests,
  dismissToast,
  pushToast,
  toastStore,
} from "@/lib/ui/toastStore";
import type { ConnStatus } from "@/lib/market/marketStore";

import { Dialog } from "./Dialog";
import { StatusDot } from "./StatusDot";
import { Toaster } from "./Toaster";

beforeEach(() => {
  _resetToastsForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const texts = () => toastStore.getState().toasts.map((t) => t.text);

describe("toastStore", () => {
  it("keeps at most three toasts, dropping the oldest", () => {
    expect(MAX_TOASTS).toBe(3);
    pushToast("success", "first");
    pushToast("success", "second");
    pushToast("error", "third");
    pushToast("success", "fourth");
    expect(texts()).toEqual(["second", "third", "fourth"]);
  });

  it("auto-dismisses a toast 4000 ms after it was pushed", () => {
    vi.useFakeTimers();
    expect(TOAST_MS).toBe(4000);
    pushToast("success", "Bought 10 AAPL at $190.00");
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(texts()).toEqual(["Bought 10 AAPL at $190.00"]);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it("dismisses early and clears the pending timer", () => {
    vi.useFakeTimers();
    const id = pushToast("error", "Insufficient cash");
    expect(vi.getTimerCount()).toBe(1);
    dismissToast(id);
    expect(texts()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timer of a toast dropped by overflow", () => {
    vi.useFakeTimers();
    for (const t of ["a", "b", "c", "d"]) pushToast("success", t);
    expect(vi.getTimerCount()).toBe(MAX_TOASTS);
  });
});

describe("Toaster", () => {
  it("renders each toast as a clamped status with the full text in title", () => {
    render(<Toaster />);
    act(() => {
      pushToast("error", "Couldn't reach the server.", "Check that FinAlly is running.");
    });
    const toast = screen.getByTestId("toast");
    expect(toast).toHaveAttribute("role", "status");
    expect(toast).toHaveAttribute("title", "Couldn't reach the server.\nCheck that FinAlly is running.");
    const text = screen.getByText("Couldn't reach the server.");
    expect(text).toHaveClass("line-clamp-2");
    expect(screen.getByText("Check that FinAlly is running.")).toHaveClass("line-clamp-2");
  });

  it("removes a toast from the stack when its dismiss button is clicked", () => {
    render(<Toaster />);
    act(() => {
      pushToast("success", "Account reset to $10,000");
    });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByTestId("toast")).toBeNull();
  });
});

describe("StatusDot", () => {
  const cases: Array<[ConnStatus, string]> = [
    ["connecting", "Connecting…"],
    ["connected", "Live"],
    ["reconnecting", "Reconnecting…"],
    ["disconnected", "Offline · retrying"],
  ];

  it.each(cases)("shows %s as a polite status with the label %s", (status, label) => {
    render(<StatusDot status={status} />);
    const pill = screen.getByTestId("connection-status");
    expect(pill).toHaveAttribute("data-state", status);
    expect(pill).toHaveAttribute("role", "status");
    expect(pill).toHaveAttribute("aria-live", "polite");
    expect(pill).toHaveTextContent(label);
  });
});

function Harness({
  open,
  busy = false,
  onClose,
}: {
  open: boolean;
  busy?: boolean;
  onClose: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button">Reset account</button>
      <Dialog
        open={open}
        busy={busy}
        onClose={onClose}
        title="Reset your account?"
        testId="reset-dialog"
        initialFocusRef={keepRef}
        footer={
          <button type="button" ref={keepRef}>
            Keep my account
          </button>
        }
      >
        This erases all positions.
      </Dialog>
    </>
  );
}

describe("Dialog", () => {
  it("opens modally, focuses the initial element and returns focus on close", () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const onClose = vi.fn();
    const { rerender } = render(<Harness open={false} onClose={onClose} />);
    const trigger = screen.getByRole("button", { name: "Reset account" });
    trigger.focus();

    rerender(<Harness open onClose={onClose} />);
    expect(showModal).toHaveBeenCalledOnce();
    const dialog = screen.getByTestId("reset-dialog");
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByRole("dialog", { name: "Reset your account?" })).toBe(dialog);
    expect(screen.getByRole("button", { name: "Keep my account" })).toHaveFocus();

    rerender(<Harness open={false} onClose={onClose} />);
    expect(dialog).not.toHaveAttribute("open");
    expect(trigger).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Esc (cancel) when idle", () => {
    const onClose = vi.fn();
    render(<Harness open onClose={onClose} />);
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(screen.getByTestId("reset-dialog"), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("ignores Esc (cancel) while busy", () => {
    const onClose = vi.fn();
    render(<Harness open busy onClose={onClose} />);
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(screen.getByTestId("reset-dialog"), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("reset-dialog")).toHaveAttribute("open");
  });
});
