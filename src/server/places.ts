"use server";

import { bostaCities, bostaDistricts, storedBostaConfig, type BostaCity, type BostaDistrict } from "./bosta";

/**
 * Bosta's governorates and areas for the checkout pickers. Public (shoppers are
 * not signed in), so only cached place lists come out: the API key stays here,
 * and only city ids from Bosta's own list are ever looked up.
 */
export async function deliveryCities(): Promise<{ cities?: BostaCity[]; error?: string }> {
  const cfg = await storedBostaConfig();
  if (!cfg) return { error: "off" };
  try {
    return { cities: await bostaCities(cfg) };
  } catch {
    return { error: "unavailable" };
  }
}

export async function deliveryDistricts(cityId: string): Promise<{ districts?: BostaDistrict[]; error?: string }> {
  const cfg = await storedBostaConfig();
  if (!cfg || typeof cityId !== "string") return { error: "off" };
  try {
    if (!(await bostaCities(cfg)).some((c) => c.id === cityId)) return { error: "unknown" };
    return { districts: await bostaDistricts(cfg, cityId) };
  } catch {
    return { error: "unavailable" };
  }
}
