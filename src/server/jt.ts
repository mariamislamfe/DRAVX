import { createHash } from "node:crypto";

/**
 * J&T Express Egypt — JMS open platform.
 *
 * Every call is a form POST with one field, `bizContent` (a JSON string), and three headers:
 *   apiAccount, timestamp (ms), digest = base64(md5(bizContent + privateKey))
 * Order calls also carry a business digest inside bizContent:
 *   base64(md5(customerCode + MD5(password + "jadada236t2").toUpperCase() + privateKey))
 * Success is `code === "1"`; the waybill number comes back as data.billCode.
 */
export const JT_DEFAULT_URL = "https://openapi.jtjms-eg.com/webopenplatformapi/api";

export type JtConfig = {
  apiAccount: string;
  privateKey: string;
  customerCode: string;
  password: string;
  baseUrl?: string;
};

export type JtParty = {
  name: string;
  mobile: string;
  prov: string;
  city: string;
  area?: string;
  address: string;
};

export type JtOrderInput = {
  txlogisticId: string;
  sender: JtParty;
  receiver: JtParty;
  /** Cash the courier collects from the customer (0 for prepaid orders). */
  cod: number;
  weightKg: number;
  pieces: number;
  items: { name: string; qty: number; price: number }[];
  remark?: string;
};

export class JtError extends Error {}

const b64md5 = (s: string) => createHash("md5").update(s, "utf8").digest("base64");
const md5hex = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

export function bizDigest(c: JtConfig) {
  return b64md5(c.customerCode + md5hex(c.password + "jadada236t2").toUpperCase() + c.privateKey);
}

async function call<T = unknown>(c: JtConfig, path: string, biz: Record<string, unknown>): Promise<T> {
  const json = JSON.stringify(biz);
  const url = `${(c.baseUrl || JT_DEFAULT_URL).replace(/\/+$/, "")}/${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        apiAccount: c.apiAccount,
        digest: b64md5(json + c.privateKey),
        timestamp: String(Date.now()),
      },
      body: new URLSearchParams({ bizContent: json }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new JtError(`Could not reach J&T (${e instanceof Error ? e.message : "network error"}).`);
  }
  const text = await res.text();
  let data: { code?: string | number; msg?: string; data?: T };
  try {
    data = JSON.parse(text);
  } catch {
    throw new JtError(`J&T replied with HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (String(data.code) !== "1") throw new JtError(`J&T: ${data.msg || "request refused"} (code ${data.code ?? res.status})`);
  return data.data as T;
}

const party = (p: JtParty) => ({
  name: p.name,
  mobile: p.mobile,
  phone: p.mobile,
  countryCode: "EGY",
  prov: p.prov,
  city: p.city,
  area: p.area || p.city,
  address: p.address,
});

/** Creates the shipment and returns J&T's waybill number. */
export async function jtCreateOrder(c: JtConfig, o: JtOrderInput) {
  const now = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  const data = await call<{ billCode?: string; txlogisticId?: string; sortingCode?: string }>(c, "order/addOrder", {
    customerCode: c.customerCode,
    digest: bizDigest(c),
    txlogisticId: o.txlogisticId,
    expressType: "EZ",
    orderType: "1",
    serviceType: "01", // courier picks up from the sender
    deliveryType: "04", // delivered to the receiver's door
    payType: "PP_PM", // shipping fee billed to the merchant account
    goodsType: "ITN1",
    priceCurrency: "EGP",
    sender: party(o.sender),
    receiver: party(o.receiver),
    sendStartTime: fmt(now),
    sendEndTime: fmt(new Date(now.getTime() + 2 * 864e5)),
    weight: o.weightKg.toFixed(2),
    totalQuantity: o.pieces,
    itemsValue: o.cod.toFixed(2), // COD amount
    isUnpackEnabled: 0,
    operateType: 1,
    remark: o.remark ?? "",
    items: o.items.map((it) => ({
      itemName: it.name.slice(0, 60),
      number: it.qty,
      itemValue: it.price.toFixed(2),
      priceCurrency: "EGP",
      desc: it.name.slice(0, 60),
    })),
  });
  if (!data?.billCode) throw new JtError("J&T accepted the order but sent no waybill number.");
  return { billCode: data.billCode, sortingCode: data.sortingCode };
}

export async function jtCancelOrder(c: JtConfig, txlogisticId: string, reason: string) {
  await call(c, "order/cancelOrder", {
    customerCode: c.customerCode,
    digest: bizDigest(c),
    orderType: "1",
    txlogisticId,
    reason,
  });
}

export type JtScan = { time: string; desc: string };

/** Tracking history for one waybill, newest first. */
export async function jtTrack(c: JtConfig, billCode: string): Promise<JtScan[]> {
  type Detail = { scanTime?: string; desc?: string; scanType?: string; scanNetworkName?: string };
  const data = await call<{ billCode?: string; details?: Detail[] }[]>(c, "logistics/trace", { billCodes: billCode });
  const details = (Array.isArray(data) ? data : []).flatMap((x) => x.details ?? []);
  return details
    .map((d) => ({ time: d.scanTime ?? "", desc: d.desc || [d.scanType, d.scanNetworkName].filter(Boolean).join(" · ") }))
    .sort((a, b) => b.time.localeCompare(a.time));
}
