/** SPIN WHEEL. Prizes and texts are edited in Dashboard → Spin wheel. */
import { formatPrice } from "@/config/brand";
import type { Discount } from "./schema";

export type PrizeType = Discount["type"] | "none";

export type WheelSlice = {
  id: string;
  label: string;
  type: PrizeType;
  value: number;
  minSubtotal: number;
  /** Chance relative to the other slices. Server-only, like the rest of the prize. */
  weight: number;
};

export type WheelSettings = {
  enabled: boolean;
  title: string;
  text: string;
  /** Seconds after the page is ready before the wheel opens by itself. */
  delay: number;
  /** Days a won code stays valid. */
  validDays: number;
  /** One spin per email, and per device, in this many days. Read at every spin, so a change applies to everyone at once. */
  againDays: number;
  slices: WheelSlice[];
};

/** What the browser gets: no chances, values or limits. */
export type PublicWheel = { title: string; text: string; delay: number; againDays: number; slices: { id: string; label: string }[] };

export type SpinResult =
  | {
      ok: true;
      sliceId: string;
      label: string;
      /** null: no prize this time */
      code: string | null;
      minSubtotal: number;
      expiresAt: string;
      used: boolean;
      spunAt: string;
      /** This device had already spun; same result as before. */
      again: boolean;
    }
  | { ok: false; error: string };

export const MIN_SLICES = 2;
export const MAX_SLICES = 12;
export const MAX_LABEL = 26;

export function prizeLabel(s: { type: PrizeType; value: number }) {
  if (s.type === "percent") return `${s.value}% off`;
  if (s.type === "fixed") return `${formatPrice(s.value)} off`;
  if (s.type === "free_shipping") return "Free shipping";
  return "Next time";
}

const slice = (id: string, type: PrizeType, value: number, weight: number): WheelSlice => ({ id, label: "", type, value, minSubtotal: 0, weight });

/** Starts switched off: every prize costs the owner money, so they turn it on. */
export const DEFAULT_WHEEL: WheelSettings = {
  enabled: false,
  title: "Give it a *spin.*",
  text: "One spin, one code. Use it at checkout.",
  delay: 4,
  validDays: 7,
  againDays: 30,
  slices: [
    slice("s1", "percent", 5, 30),
    slice("s2", "none", 0, 20),
    slice("s3", "percent", 10, 20),
    slice("s4", "free_shipping", 0, 15),
    slice("s5", "percent", 15, 10),
    slice("s6", "none", 0, 5),
  ],
};

/** When a device that spun at `spunAt` may spin again. */
export const nextSpin = (spunAt: string, againDays: number) => new Date(new Date(spunAt).getTime() + againDays * 86_400_000);

/** The storefront's copy, or undefined while the wheel is off. */
export function publicWheel(w: WheelSettings | undefined): PublicWheel | undefined {
  if (!w?.enabled || w.slices.length < MIN_SLICES) return undefined;
  return { title: w.title, text: w.text, delay: w.delay, againDays: w.againDays, slices: w.slices.map((s) => ({ id: s.id, label: s.label || prizeLabel(s) })) };
}
