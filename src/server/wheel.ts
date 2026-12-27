/**
 * SPIN WHEEL, server side. The prize is drawn here, never in the browser, and
 * each win is its own random code that works for one order.
 *
 * Spins live in the `wheel_spins` table, or <DATA_DIR>/wheel.json when the
 * store runs on local files.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHmac, randomInt } from "node:crypto";
import type { Discount } from "@/data/schema";
import { prizeLabel, type WheelSettings } from "@/data/wheel";
import { DATA_DIR } from "./db";
import {
  neonAddSpin,
  neonClaimSpin,
  neonCountSpins,
  neonEmailSpunAt,
  neonEnabled,
  neonGetSpin,
  neonSettleSpin,
  neonSpinStats,
  type SpinRow,
} from "./neon";

export type { SpinRow };

const DAY = 86_400_000;
/** Mobile networks put many people behind one address, so this only stops scripts. */
const SPINS_PER_HOUR = 20;
/** Rejected tries (wrong or already used emails) aren't saved, so they are counted in memory. */
const TRIES_PER_HOUR = 80;
const WIN = /^SPIN-[A-Z2-9]{8}$/;

export const isWheelCode = (code: string) => WIN.test(code);

/* --- local file backend -------------------------------------------------- */

const FILE = path.join(DATA_DIR, "wheel.json");
let queue: Promise<unknown> = Promise.resolve();

async function readLocal(): Promise<SpinRow[]> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

/** One at a time, so two claims can't both see an unused code. */
function local<T>(fn: (rows: SpinRow[]) => T, write = false): Promise<T> {
  const run = queue.then(async () => {
    const rows = await readLocal();
    const out = fn(rows);
    if (write) {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(FILE, JSON.stringify(rows, null, 2), "utf8");
    }
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

/* --- spins ----------------------------------------------------------------- */

export function getSpin(code: string): Promise<SpinRow | undefined> {
  return neonEnabled() ? neonGetSpin(code) : local((rows) => rows.find((r) => r.code === code));
}

const hashIp = (ip: string) =>
  createHmac("sha256", process.env.DATABASE_URL ?? "dravx-local").update(ip).digest("hex").slice(0, 32);

let tries = { hour: 0, byIp: new Map<string, number>() };

function tooManyTries(ipHash: string) {
  const hour = Math.floor(Date.now() / 3_600_000);
  if (tries.hour !== hour) tries = { hour, byIp: new Map() };
  const n = (tries.byIp.get(ipHash) ?? 0) + 1;
  tries.byIp.set(ipHash, n);
  return n > TRIES_PER_HOUR;
}

export async function tooManySpins(ip: string) {
  const ipHash = hashIp(ip);
  if (tooManyTries(ipHash)) return true;
  const since = new Date(Date.now() - DAY / 24).toISOString();
  const n = neonEnabled()
    ? await neonCountSpins(ipHash, since)
    : await local((rows) => rows.filter((r) => r.ip_hash === ipHash && r.created_at > since).length);
  return n >= SPINS_PER_HOUR;
}

// no 0/O or 1/I, so a code can be read out loud
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const random = (n: number) => Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** The address as typed (lower-case), or null when it isn't one. */
export function cleanEmail(v: unknown): string | null {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  return e.length <= 160 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>.]{2,}$/.test(e) ? e : null;
}

/** Same mailbox, same key: drops +tags everywhere, and dots on Gmail (which ignores them). */
function mailbox(email: string) {
  const at = email.lastIndexOf("@");
  let name = email.slice(0, at).split("+")[0] || email.slice(0, at);
  let host = email.slice(at + 1);
  if (host === "googlemail.com") host = "gmail.com";
  if (host === "gmail.com") name = name.replace(/\./g, "");
  return `${name}@${host}`;
}

/** Draws a prize. When this email has already had its turn: the time it had it. */
export async function spin(w: WheelSettings, ip: string, email: string): Promise<{ row: SpinRow } | { spunAt: string }> {
  let left = randomInt(w.slices.reduce((s, x) => s + x.weight, 0));
  const prize = w.slices.find((x) => (left -= x.weight) < 0)!;
  const now = Date.now();
  const row: SpinRow = {
    code: `${prize.type === "none" ? "NONE" : "SPIN"}-${random(8)}`,
    slice_id: prize.id,
    label: prize.label || prizeLabel(prize),
    type: prize.type,
    value: prize.value,
    min_subtotal: prize.minSubtotal,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + w.validDays * DAY).toISOString(),
    used_at: null,
    order_number: null,
    ip_hash: hashIp(ip),
    email,
    email_key: mailbox(email),
  };
  const since = new Date(now - w.againDays * DAY).toISOString();
  if (neonEnabled()) {
    if (await neonAddSpin(row, since)) return { row };
    return { spunAt: (await neonEmailSpunAt(row.email_key)) ?? row.created_at };
  }
  return local((rows): { row: SpinRow } | { spunAt: string } => {
    const last = rows.find((r) => r.email_key === row.email_key);
    if (last && last.created_at > since) return { spunAt: last.created_at };
    rows.unshift(row);
    return { row };
  }, true);
}

/* --- codes at checkout ------------------------------------------------------ */

/** The won code as an ordinary discount, so checkout applies one set of rules. */
export const spinDiscount = (r: SpinRow): Discount => ({
  code: r.code,
  type: r.type as Discount["type"],
  value: r.value,
  minSubtotal: r.min_subtotal,
  maxUses: 0, // single use is enforced by claimSpin
  uses: 0,
  active: true,
  createdAt: r.created_at,
});

export function spinProblem(r: SpinRow | undefined): string | null {
  if (!r || r.type === "none") return "That code isn't valid.";
  if (r.used_at) return "That code has already been used.";
  if (r.expires_at <= new Date().toISOString()) return "That code has expired.";
  return null;
}

/** Takes the code for one order. Undefined when it was used, expired or never existed. */
export function claimSpin(code: string): Promise<SpinRow | undefined> {
  if (neonEnabled()) return neonClaimSpin(code);
  return local((rows) => {
    const r = rows.find((x) => x.code === code);
    if (spinProblem(r)) return undefined;
    r!.used_at = new Date().toISOString();
    return { ...r! };
  }, true);
}

/** Order number once it exists; null gives the code back when no order was made. */
export async function settleSpin(code: string, order: string | null): Promise<void> {
  if (neonEnabled()) return neonSettleSpin(code, order);
  await local((rows) => {
    const r = rows.find((x) => x.code === code);
    if (!r) return;
    if (order) r.order_number = order;
    else if (!r.order_number) r.used_at = null;
  }, true);
}

/* --- dashboard -------------------------------------------------------------- */

export function spinStats(limit = 50) {
  if (neonEnabled()) return neonSpinStats(limit);
  return local((rows) => {
    const wins = rows.filter((r) => r.type !== "none");
    return { spins: rows.length, codes: wins.length, used: wins.filter((r) => r.used_at).length, recent: wins.slice(0, limit) };
  });
}
