import { nextSpin, type SpinResult } from "@/data/wheel";

/** The visitor's own spin, kept in the browser so checkout can fill the code in. */
export type SavedSpin = Extract<SpinResult, { ok: true }>;

const KEY = "dravx-wheel";
const SEEN = "dravx-wheel-seen";

const ahead = (iso: string) => new Date(iso).getTime() > Date.now();

function stored(): SavedSpin | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

/** This visitor's result while it still counts. */
export function savedSpin(): SavedSpin | null {
  const s = stored();
  return s && ahead(s.expiresAt) ? s : null;
}

/** Has had their spin for now. */
export function hasSpun(againDays: number): boolean {
  const s = stored();
  return !!s && nextSpin(s.spunAt, againDays).getTime() > Date.now();
}

export function saveSpin(s: SavedSpin) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

/** The code went into an order, or the server says it is dead. */
export function retireSpin(code: string) {
  const s = savedSpin();
  if (s?.code === code) saveSpin({ ...s, used: true });
}

/** The wheel opens by itself once per visit. */
export function wheelSeen(mark = false): boolean {
  try {
    if (mark) sessionStorage.setItem(SEEN, "1");
    return sessionStorage.getItem(SEEN) === "1";
  } catch {
    return true;
  }
}
