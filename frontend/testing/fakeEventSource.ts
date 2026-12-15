// frontend/testing/fakeEventSource.ts
// A controllable EventSource for jsdom, which has none. Tests drive the connection by hand:
// emitOpen, emitMessage (JSON-encodes like backend/app/market/stream.py), emitRaw, emitError.

type Handler<E> = ((event: E) => void) | null;

export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  static instances: FakeEventSource[] = [];

  /** The most recently created source. Throws when none exists, so a test fails loudly. */
  static latest(): FakeEventSource {
    const last = FakeEventSource.instances.at(-1);
    if (!last) throw new Error("No FakeEventSource has been created");
    return last;
  }

  static reset(): void {
    FakeEventSource.instances = [];
  }

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;

  url: string;
  readyState: 0 | 1 | 2 = 0;
  closed = false;
  withCredentials = false;
  onopen: Handler<Event> = null;
  onmessage: Handler<MessageEvent> = null;
  onerror: Handler<Event> = null;

  constructor(url: string | URL) {
    this.url = String(url);
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.readyState = 2;
    this.closed = true;
  }

  emitOpen(): void {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }

  emitMessage(payload: unknown): void {
    this.emitRaw(JSON.stringify(payload));
  }

  emitRaw(data: string): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  emitError(readyState: 0 | 2): void {
    this.readyState = readyState; // `closed` stays false: it records a close() by the app
    this.onerror?.(new Event("error"));
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return true;
  }
}
