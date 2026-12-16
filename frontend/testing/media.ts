// frontend/testing/media.ts
// A window.matchMedia stub for tests that need a viewport (03-UI-SPEC "Layout": the chat docks at
// (min-width: 1280px)). Every list it returns reads the current predicate, so changeMatchMedia
// flips all of them and fires "change" on each list whose result changed. vitest.setup.ts's
// vi.unstubAllGlobals() restores the default stub (nothing matches) after every test.
import { vi } from "vitest";

type Listener = (event: MediaQueryListEvent) => void;

let predicate: (query: string) => boolean = () => false;
const lists = new Set<{ query: string; last: boolean; listeners: Set<Listener> }>();

/** Install a matchMedia stub whose lists report `matches(query)`, with "change" support. */
export function stubMatchMedia(matches: (query: string) => boolean): void {
  predicate = matches;
  lists.clear();
  vi.stubGlobal("matchMedia", (query: string): MediaQueryList => {
    const entry = { query, last: predicate(query), listeners: new Set<Listener>() };
    lists.add(entry);
    const list = {
      get matches() {
        return predicate(query);
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => entry.listeners.add(listener),
      removeEventListener: (_type: string, listener: Listener) => entry.listeners.delete(listener),
      addListener: (listener: Listener) => entry.listeners.add(listener),
      removeListener: (listener: Listener) => entry.listeners.delete(listener),
      dispatchEvent: () => false,
    };
    return list as unknown as MediaQueryList;
  });
}

/** Swap the predicate and fire "change" on every list whose result changed (a viewport resize). */
export function changeMatchMedia(matches: (query: string) => boolean): void {
  predicate = matches;
  for (const entry of lists) {
    const next = predicate(entry.query);
    if (next === entry.last) continue;
    entry.last = next;
    const event = { matches: next, media: entry.query } as MediaQueryListEvent;
    for (const listener of [...entry.listeners]) listener(event);
  }
}

/** The desktop breakpoint only (prefers-reduced-motion and every other query stay false). */
export const desktop = (query: string): boolean => query === "(min-width: 1280px)";
/** No query matches: below 1280 px. */
export const narrow = (): boolean => false;
