// frontend/lib/chat/chatLayoutStore.ts
// Where the chat is shown (03-UI-SPEC "Layout"): docked or drawer by the (min-width: 1280px)
// query, the docked panel's collapse flag persisted in localStorage, and the drawer's open state.
// The static export prerenders HTML, so both browser reads go through useSyncExternalStore with a
// server snapshot (expanded, docked); nothing here touches `window` during server rendering.
// isChatVisible answers "can the user see the conversation?" without React, for plan 03-08.
import { useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

export const COLLAPSE_KEY = "finally:chat-collapsed";
export const DESKTOP_QUERY = "(min-width: 1280px)";

// --- collapse flag ---

/**
 * The value set during this page view, ahead of storage: a private-mode browser that refuses
 * writes still collapses until reload. Null means "read localStorage".
 */
let collapsedOverride: boolean | null = null;
const collapseListeners = new Set<() => void>();

function readCollapsed(): boolean {
  if (collapsedOverride !== null) return collapsedOverride;
  try {
    // Only the exact string collapses; any other value, or none, is expanded (T-03-22).
    return window.localStorage.getItem(COLLAPSE_KEY) === "true";
  } catch {
    return false; // unreadable storage (private mode): expanded
  }
}

function notifyCollapse(): void {
  for (const listener of [...collapseListeners]) listener();
}

function onStorage(event: StorageEvent): void {
  // Another tab changed the flag: storage is authoritative again.
  if (event.key !== COLLAPSE_KEY && event.key !== null) return;
  collapsedOverride = null;
  notifyCollapse();
}

function subscribeCollapsed(listener: () => void): () => void {
  if (collapseListeners.size === 0) window.addEventListener("storage", onStorage);
  collapseListeners.add(listener);
  return () => {
    collapseListeners.delete(listener);
    if (collapseListeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** Whether the docked panel is collapsed to the rail. Expanded on the server and by default. */
export function useChatCollapsed(): boolean {
  return useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
}

/** Collapse or expand the docked panel and persist the choice; a failed write is ignored. */
export function setChatCollapsed(value: boolean): void {
  collapsedOverride = value;
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? "true" : "false");
  } catch {
    // Storage unavailable: the in-memory value still applies until reload.
  }
  notifyCollapse();
}

// --- desktop query ---

function readDesktop(): boolean {
  // No matchMedia at all: treat as docked, the server snapshot.
  return window.matchMedia?.(DESKTOP_QUERY).matches ?? true;
}

function subscribeDesktop(listener: () => void): () => void {
  const list = window.matchMedia?.(DESKTOP_QUERY);
  if (!list) return () => {};
  list.addEventListener("change", listener);
  return () => list.removeEventListener("change", listener);
}

/** True from 1280 px up (the docked panel or rail), false below (the drawer). Docked on the server. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribeDesktop, readDesktop, () => true);
}

// --- drawer ---

export type ChatLayoutState = { drawerOpen: boolean };

export const chatLayoutStore = createStore<ChatLayoutState>()(() => ({ drawerOpen: false }));

export function openChatDrawer(): void {
  if (!chatLayoutStore.getState().drawerOpen) chatLayoutStore.setState({ drawerOpen: true });
}

/** Close the drawer. A pending chat request is untouched: it lives in the chat store. */
export function closeChatDrawer(): void {
  if (chatLayoutStore.getState().drawerOpen) chatLayoutStore.setState({ drawerOpen: false });
}

export function useChatDrawerOpen(): boolean {
  return useStore(chatLayoutStore, (s) => s.drawerOpen);
}

/** The header toggle, where focus returns when the drawer closes. */
let chatToggle: HTMLElement | null = null;

/** A ref callback for the header toggle: registers it as the drawer's focus-return target. */
export function registerChatToggle(el: HTMLElement | null): void {
  chatToggle = el;
}

/** Move focus back to the registered header toggle, if one is mounted. */
export function focusChatToggle(): void {
  chatToggle?.focus();
}

// --- visibility ---

/** Whether the conversation is on screen: docked and expanded, or the drawer open below 1280 px. */
export function isChatVisible(): boolean {
  if (typeof window === "undefined") return false;
  return readDesktop() ? !readCollapsed() : chatLayoutStore.getState().drawerOpen;
}

/** Back to the defaults: drawer closed, flag expanded and removed from storage. */
export function _resetChatLayoutForTests(): void {
  chatLayoutStore.setState(chatLayoutStore.getInitialState(), true);
  collapsedOverride = null;
  chatToggle = null;
  try {
    window.localStorage.removeItem(COLLAPSE_KEY);
  } catch {
    // ignore
  }
  notifyCollapse();
}
