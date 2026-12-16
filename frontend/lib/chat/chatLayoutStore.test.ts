// frontend/lib/chat/chatLayoutStore.test.ts
// The chat layout store (03-UI-SPEC "Layout"): the persisted collapse flag, the desktop media
// query, the drawer state and isChatVisible, which plan 03-08 uses to decide on a toast.
import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  _resetChatLayoutForTests,
  COLLAPSE_KEY,
  chatLayoutStore,
  closeChatDrawer,
  DESKTOP_QUERY,
  isChatVisible,
  openChatDrawer,
  setChatCollapsed,
  useChatCollapsed,
  useChatDrawerOpen,
  useIsDesktop,
} from "@/lib/chat/chatLayoutStore";
import { changeMatchMedia, desktop, narrow, stubMatchMedia } from "@/testing/media";

describe("chat layout store", () => {
  beforeEach(() => {
    localStorage.clear();
    _resetChatLayoutForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the keys and the breakpoint from the UI-SPEC", () => {
    expect(COLLAPSE_KEY).toBe("finally:chat-collapsed");
    expect(DESKTOP_QUERY).toBe("(min-width: 1280px)");
  });

  it("reads exactly 'true' from localStorage as collapsed and anything else as expanded", () => {
    const { result, unmount } = renderHook(() => useChatCollapsed());
    expect(result.current).toBe(false);
    unmount();

    localStorage.setItem(COLLAPSE_KEY, "true");
    expect(renderHook(() => useChatCollapsed()).result.current).toBe(true);

    for (const value of ["false", "TRUE", "1", "yes", ""]) {
      localStorage.setItem(COLLAPSE_KEY, value);
      expect(renderHook(() => useChatCollapsed()).result.current).toBe(false);
    }
  });

  it("writes the flag and notifies subscribers", () => {
    const { result } = renderHook(() => useChatCollapsed());
    expect(result.current).toBe(false);

    act(() => setChatCollapsed(true));
    expect(result.current).toBe(true);
    expect(localStorage.getItem(COLLAPSE_KEY)).toBe("true");

    act(() => setChatCollapsed(false));
    expect(result.current).toBe(false);
    expect(localStorage.getItem(COLLAPSE_KEY)).toBe("false");
  });

  it("follows a change made in another tab through the storage event", () => {
    const { result } = renderHook(() => useChatCollapsed());
    act(() => {
      localStorage.setItem(COLLAPSE_KEY, "true");
      window.dispatchEvent(new StorageEvent("storage", { key: COLLAPSE_KEY, newValue: "true" }));
    });
    expect(result.current).toBe(true);
  });

  it("falls back to expanded when localStorage cannot be read, and never throws on write", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    const { result } = renderHook(() => useChatCollapsed());
    expect(result.current).toBe(false);

    // The toggle still works for this page view.
    expect(() => act(() => setChatCollapsed(true))).not.toThrow();
    expect(result.current).toBe(true);
  });

  it("renders expanded on the server whatever localStorage holds", () => {
    localStorage.setItem(COLLAPSE_KEY, "true");
    function Probe() {
      return createElement("span", null, useChatCollapsed() ? "rail" : "panel");
    }
    expect(renderToString(createElement(Probe))).toBe("<span>panel</span>");
  });

  it("reports the desktop query and follows its change event", () => {
    stubMatchMedia(narrow);
    const { result } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(false);

    act(() => changeMatchMedia(desktop));
    expect(result.current).toBe(true);

    act(() => changeMatchMedia(narrow));
    expect(result.current).toBe(false);
  });

  it("renders docked on the server", () => {
    function Probe() {
      return createElement("span", null, useIsDesktop() ? "docked" : "drawer");
    }
    expect(renderToString(createElement(Probe))).toBe("<span>docked</span>");
  });

  it("opens and closes the drawer", () => {
    const { result } = renderHook(() => useChatDrawerOpen());
    expect(result.current).toBe(false);

    act(() => openChatDrawer());
    expect(result.current).toBe(true);
    expect(chatLayoutStore.getState().drawerOpen).toBe(true);

    act(() => closeChatDrawer());
    expect(result.current).toBe(false);
  });

  it("is visible on desktop when expanded, and below 1280 px only while the drawer is open", () => {
    stubMatchMedia(desktop);
    expect(isChatVisible()).toBe(true);
    setChatCollapsed(true);
    expect(isChatVisible()).toBe(false);
    // The drawer does not count on desktop.
    openChatDrawer();
    expect(isChatVisible()).toBe(false);

    _resetChatLayoutForTests();
    stubMatchMedia(narrow);
    expect(isChatVisible()).toBe(false);
    openChatDrawer();
    expect(isChatVisible()).toBe(true);
    // The collapse flag does not count below 1280 px.
    setChatCollapsed(true);
    expect(isChatVisible()).toBe(true);
    closeChatDrawer();
    expect(isChatVisible()).toBe(false);
  });

  it("resets the drawer, the flag and its storage for tests", () => {
    setChatCollapsed(true);
    openChatDrawer();
    _resetChatLayoutForTests();
    expect(chatLayoutStore.getState().drawerOpen).toBe(false);
    expect(localStorage.getItem(COLLAPSE_KEY)).toBeNull();
    expect(renderHook(() => useChatCollapsed()).result.current).toBe(false);
  });
});
