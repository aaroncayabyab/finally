/** PLAN §6: 1-5 letters, optional `.` class suffix (e.g. BRK.B); matches the backend. */
export const TICKER_RE = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/;

export const normalizeTicker = (s: string) => s.trim().toUpperCase();

export const isValidTicker = (s: string) => TICKER_RE.test(normalizeTicker(s));
