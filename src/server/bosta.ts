/**
 * Bosta (Egypt) — REST API v2.
 *
 * Every call sends the raw API key in the `Authorization` header (no "Bearer").
 * Replies look like { success, message, data }; failures carry success:false and a message.
 * Paths checked against the live API: POST deliveries, GET deliveries/business/:tn,
 * DELETE deliveries/business/:tn/terminate.
 */
import { readDB } from "./db";
import places from "@/data/bosta-places.json";

const LIVE = "https://app.bosta.co/api/v2";
const STAGING = "https://stg-app.bosta.co/api/v2";

export type BostaConfig = { apiKey: string; mode?: string; pickupLocationId?: string };

export class BostaError extends Error {}

const base = (c: BostaConfig) => (/^(test|staging|stg)$/i.test(c.mode?.trim() ?? "") ? STAGING : LIVE);

async function call<T>(c: BostaConfig, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base(c)}/${path}`, {
      method,
      headers: { Authorization: c.apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new BostaError(`Could not reach Bosta (${e instanceof Error ? e.message : "network error"}).`);
  }
  const text = await res.text();
  let data: { success?: boolean; message?: string; data?: T };
  try {
    data = JSON.parse(text);
  } catch {
    throw new BostaError(`Bosta replied with HTTP ${res.status}.`);
  }
  if (res.status === 401 || res.status === 403) throw new BostaError("Bosta rejected the API key.");
  if (!res.ok || data.success === false) throw new BostaError(`Bosta: ${data.message || `HTTP ${res.status}`}`);
  return data.data as T;
}

/* ---------------- places ---------------- */
/*
 * Bosta's governorates and areas, saved in the repo (src/data/bosta-places.json)
 * so checkout never waits on Bosta's API. Refresh with: node scripts/bosta-places.mjs
 */

export type BostaCity = { id: string; name: string; nameAr: string };
export type BostaDistrict = { id: string; name: string; nameAr: string; zone: string };

const SNAP = places as { fetchedAt: string; cities: (BostaCity & { districts: BostaDistrict[] })[] };
const CITIES: BostaCity[] = SNAP.cities.map(({ id, name, nameAr }) => ({ id, name, nameAr }));

export async function bostaCities(_c?: BostaConfig): Promise<BostaCity[]> {
  return CITIES;
}

export async function bostaDistricts(_c: BostaConfig | undefined, cityId: string): Promise<BostaDistrict[]> {
  return SNAP.cities.find((c) => c.id === cityId)?.districts ?? [];
}

/** The saved, switched-on Bosta connection, or null. Server only: the key never leaves it. */
export async function storedBostaConfig(): Promise<BostaConfig | null> {
  const st = (await readDB()).integrations.bosta;
  if (!st?.enabled || !st.fields.apiKey) return null;
  return { apiKey: st.fields.apiKey, mode: st.fields.mode, pickupLocationId: st.fields.pickupLocationId };
}

/** Checks a city + district pair against Bosta's lists. */
export async function resolveBostaPlace(c: BostaConfig, cityId: string, districtId: string) {
  const city = (await bostaCities(c)).find((x) => x.id === cityId);
  if (!city) return null;
  const district = (await bostaDistricts(c, city.id)).find((x) => x.id === districtId);
  return district ? { city, district } : null;
}

/* ---------------- prices ---------------- */

/** The city Bosta picks parcels up from: the chosen pickup location, else the default one. */
export async function bostaPickupCity(c: BostaConfig): Promise<string> {
  type Loc = { _id: string; isDefault?: boolean; address?: { city?: { name?: string } } };
  const data = await call<{ list?: Loc[] } | Loc[]>(c, "GET", "pickup-locations");
  const list = Array.isArray(data) ? data : data?.list ?? [];
  const loc = list.find((l) => l._id === c.pickupLocationId?.trim()) ?? list.find((l) => l.isDefault) ?? list[0];
  const city = loc?.address?.city?.name;
  if (!city) throw new BostaError("No pickup location on the Bosta account.");
  return city;
}

/** Bosta's shipping fee (EGP, before VAT) for one parcel from the pickup city to a governorate. */
export async function bostaShippingFee(c: BostaConfig, pickupCity: string, dropOffCity: string): Promise<number> {
  const q = new URLSearchParams({ type: "SEND", cod: "0", dropOffCity, pickupCity, size: "Normal" });
  const d = await call<{ shippingFee?: number }>(c, "GET", `pricing/shipment/calculator?${q}`);
  if (typeof d?.shippingFee !== "number") throw new BostaError(`Bosta sent no price for ${dropOffCity}.`);
  return d.shippingFee;
}

/* ---------------- deliveries ---------------- */

export type BostaDeliveryInput = {
  businessReference: string;
  receiver: { name: string; phone: string; email?: string };
  city: string; // Bosta city name, from bostaCities()
  districtId: string;
  firstLine: string;
  secondLine?: string;
  cod: number;
  itemsCount: number;
  description: string;
  notes?: string;
  allowToOpenPackage: boolean;
};

/** Egyptian mobile in the 01XXXXXXXXX form Bosta expects. */
export function egPhone(raw: string) {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d.startsWith("1")) d = `0${d}`;
  return d;
}

export async function bostaCreateDelivery(c: BostaConfig, o: BostaDeliveryInput) {
  const [firstName, ...rest] = o.receiver.name.trim().split(/\s+/);
  const data = await call<{ _id?: string; trackingNumber?: string | number }>(c, "POST", "deliveries?apiVersion=1", {
    type: 10, // normal send to the customer
    specs: { packageType: "Parcel", packageDetails: { itemsCount: o.itemsCount, description: o.description.slice(0, 250) } },
    cod: Math.round(o.cod * 100) / 100,
    dropOffAddress: { city: o.city, districtId: o.districtId, firstLine: o.firstLine, secondLine: o.secondLine || undefined },
    receiver: { firstName: firstName || "Customer", lastName: rest.join(" ") || "-", phone: o.receiver.phone, email: o.receiver.email || undefined },
    businessReference: o.businessReference,
    notes: o.notes?.slice(0, 500) || undefined,
    allowToOpenPackage: o.allowToOpenPackage,
    businessLocationId: c.pickupLocationId?.trim() || undefined,
  });
  if (!data?.trackingNumber) throw new BostaError("Bosta accepted the delivery but sent no tracking number.");
  return { trackingNumber: String(data.trackingNumber), deliveryId: data._id };
}

export async function bostaTerminate(c: BostaConfig, trackingNumber: string) {
  await call(c, "DELETE", `deliveries/business/${encodeURIComponent(trackingNumber)}/terminate`);
}

export type BostaScan = { time: string; desc: string };

/** Current state and history, newest first. */
export async function bostaTrack(c: BostaConfig, trackingNumber: string): Promise<{ state: string; scans: BostaScan[] }> {
  type Ev = { value?: string; state?: string; code?: number; date?: string; timestamp?: string; done?: boolean };
  type Raw = { state?: { value?: string } | string; timeline?: Ev[]; history?: Ev[]; TransitEvents?: Ev[] };
  const d = await call<Raw>(c, "GET", `deliveries/business/${encodeURIComponent(trackingNumber)}`);
  const state = typeof d?.state === "string" ? d.state : d?.state?.value ?? "";
  const events = d?.timeline ?? d?.history ?? d?.TransitEvents ?? [];
  const scans = events
    .filter((e) => e.done !== false && (e.date || e.timestamp))
    .map((e) => ({ time: e.date ?? e.timestamp ?? "", desc: e.value ?? e.state ?? (e.code != null ? `State ${e.code}` : "") }))
    .sort((a, b) => b.time.localeCompare(a.time));
  return { state, scans };
}
