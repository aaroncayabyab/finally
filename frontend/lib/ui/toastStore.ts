// frontend/lib/ui/toastStore.ts
// Bounded toast queue (02-UI-SPEC Toast primitive and "toast stack overflow"): at most three
// visible, a fourth dismisses the oldest, each dismisses itself after 4 s. Timers live in this
// module, not in React, and are cleared on every dismissal so a burst cannot leak them (T-02-10).
import { createStore } from "zustand/vanilla";

export type ToastKind = "success" | "error";

export type Toast = { id: number; kind: ToastKind; text: string; detail?: string };

export type ToastState = { toasts: Toast[] };

export const MAX_TOASTS = 3;
export const TOAST_MS = 4000;

export const toastStore = createStore<ToastState>()(() => ({ toasts: [] }));

let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function clearTimer(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

/** Show a toast and return its id. Server text is shown as plain React text by the Toaster. */
export function pushToast(kind: ToastKind, text: string, detail?: string): number {
  const id = nextId++;
  const toast: Toast = detail === undefined ? { id, kind, text } : { id, kind, text, detail };
  const toasts = [...toastStore.getState().toasts, toast];
  const dropped = toasts.splice(0, Math.max(0, toasts.length - MAX_TOASTS));
  for (const old of dropped) clearTimer(old.id);
  toastStore.setState({ toasts });
  timers.set(
    id,
    setTimeout(() => dismissToast(id), TOAST_MS),
  );
  return id;
}

export function dismissToast(id: number): void {
  clearTimer(id);
  const { toasts } = toastStore.getState();
  if (!toasts.some((t) => t.id === id)) return;
  toastStore.setState({ toasts: toasts.filter((t) => t.id !== id) });
}

export function _resetToastsForTests(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  nextId = 1;
  toastStore.setState({ toasts: [] });
}
