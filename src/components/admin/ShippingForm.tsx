"use client";

import { useActionState, useState, useTransition } from "react";
import { bostaPrices, saveShipping } from "@/server/admin";
import type { Settings, ShippingZone } from "@/data/schema";
import type { BostaCity } from "@/server/bosta";
import styles from "./Admin.module.css";

type Zone = { name: string; fee: string; days: string; bostaCityId: string };

const EGYPT = [
  "Cairo",
  "Giza",
  "Alexandria",
  "Qalyubia",
  "Sharqia",
  "Dakahlia",
  "Gharbia",
  "Monufia",
  "Beheira",
  "Kafr El Sheikh",
  "Damietta",
  "Port Said",
  "Ismailia",
  "Suez",
  "Faiyum",
  "Beni Suef",
  "Minya",
  "Asyut",
  "Sohag",
  "Qena",
  "Luxor",
  "Aswan",
  "Red Sea",
  "Matrouh",
  "North Sinai",
  "South Sinai",
  "New Valley",
];

const toRow = (z: ShippingZone): Zone => ({ name: z.name, fee: String(z.fee), days: z.days ?? "", bostaCityId: z.bostaCityId ?? "" });

/** `bostaCities`: set when Bosta is connected. Zones are then Bosta governorates and checkout prices them automatically. */
export function ShippingForm({ settings: s, bostaCities }: { settings: Settings; bostaCities?: BostaCity[] }) {
  const bosta = !!bostaCities?.length;
  const [loadingPrices, startPrices] = useTransition();
  const [withVat, setWithVat] = useState(true);
  const [priceMsg, setPriceMsg] = useState<{ ok?: string; error?: string }>();
  const fillBostaPrices = () =>
    startPrices(async () => {
      setPriceMsg(undefined);
      const r = await bostaPrices();
      if (r.error || !r.fees) return setPriceMsg({ error: r.error ?? "Could not load prices." });
      const fees = r.fees;
      const price = (id: string) => (fees[id] === undefined ? undefined : String(Math.ceil(fees[id] * (withVat ? 1.14 : 1))));
      setZones((z) => {
        const rows = z.map((row) => (price(row.bostaCityId) ? { ...row, fee: price(row.bostaCityId)! } : row));
        // add any governorate that isn't listed yet
        for (const c of bostaCities!) {
          if (!rows.some((row) => row.bostaCityId === c.id) && price(c.id)) rows.push({ name: c.name, fee: price(c.id)!, days: "", bostaCityId: c.id });
        }
        return rows;
      });
      setPriceMsg({
        ok: `Filled ${Object.keys(fees).length} governorates with Bosta's prices from ${r.pickupCity}${withVat ? " + 14% VAT" : ""}. Check them, then save.`,
        error: r.failed?.length ? `Bosta didn't answer for: ${r.failed.join(", ")}. Try again or set them by hand.` : undefined,
      });
    });
  const [state, action, pending] = useActionState(saveShipping, {});
  const [zones, setZones] = useState<Zone[]>(() => (s.shippingZones ?? []).map(toRow));

  const update = (i: number, p: Partial<Zone>) => setZones((z) => z.map((row, j) => (j === i ? { ...row, ...p } : row)));
  const addEgypt = () =>
    setZones((z) =>
      bosta
        ? [
            ...z,
            ...bostaCities!
              .filter((c) => !z.some((r) => r.bostaCityId === c.id))
              .map((c) => ({ name: c.name, fee: String(s.shippingFee), days: "", bostaCityId: c.id })),
          ]
        : [
            ...z,
            ...EGYPT.filter((n) => !z.some((r) => r.name.toLowerCase() === n.toLowerCase())).map((n) => ({ name: n, fee: String(s.shippingFee), days: "", bostaCityId: "" })),
          ],
    );

  return (
    <form action={action} className={styles.stack}>
      <input type="hidden" name="zones" value={JSON.stringify(zones.map((z) => ({ name: z.name, fee: Number(z.fee) || 0, days: z.days, bostaCityId: bosta ? z.bostaCityId : "" })))} />

      <section className={styles.card}>
        <h2>Rates</h2>
        <div className={styles.grid2}>
          <label className={styles.field}>
            <span>Standard shipping fee</span>
            <input type="number" name="shippingFee" min={0} step="0.01" defaultValue={s.shippingFee} />
            <small>{bosta ? "Used for governorates without their own fee below" : "Used when there are no zones below"}</small>
          </label>
          <label className={styles.field}>
            <span>Free shipping from</span>
            <input type="number" name="freeShippingThreshold" min={0} step="0.01" defaultValue={s.freeShippingThreshold} />
            <small>Order subtotal for free delivery · 0 = never free</small>
          </label>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.methodHead}>
          <div>
            <h2 className={styles.cardTitle} style={{ marginBottom: 4 }}>
              Delivery zones
            </h2>
            <p className={styles.muted}>
              {bosta
                ? "Each zone is a Bosta governorate. At checkout the fee follows the governorate the customer picks; governorates not listed pay the standard fee."
                : "Optional. With zones, the customer picks their area at checkout and pays that zone's fee."}
            </p>
          </div>
        </div>
        {zones.length > 0 && (
          <div className={styles.zoneList}>
            <div className={`${styles.zoneRow} ${styles.zoneHead}`} aria-hidden="true">
              <span>Area</span>
              <span>Fee</span>
              <span>Delivery time</span>
              <span />
            </div>
            {zones.map((z, i) => (
              <div key={i} className={styles.zoneRow}>
                {bosta ? (
                  <select
                    value={z.bostaCityId}
                    onChange={(e) => update(i, { bostaCityId: e.target.value, name: bostaCities!.find((c) => c.id === e.target.value)?.name ?? z.name })}
                    aria-label="Governorate"
                  >
                    <option value="">{z.name ? `${z.name} (choose governorate)` : "Choose governorate…"}</option>
                    {bostaCities!.map((c) => (
                      <option key={c.id} value={c.id} disabled={c.id !== z.bostaCityId && zones.some((r) => r.bostaCityId === c.id)}>
                        {c.name}
                        {c.nameAr ? ` · ${c.nameAr}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input value={z.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="Cairo" aria-label="Area name" />
                )}
                <input type="number" min={0} step="0.01" value={z.fee} onChange={(e) => update(i, { fee: e.target.value })} aria-label="Fee" />
                <input value={z.days} onChange={(e) => update(i, { days: e.target.value })} placeholder="2–3 days" aria-label="Delivery time" />
                <button type="button" className={styles.chartX} onClick={() => setZones((all) => all.filter((_, j) => j !== i))} aria-label={`Remove ${z.name || "zone"}`}>
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div className={styles.actions} style={{ marginTop: 12 }}>
          <button type="button" className={`${styles.btnGhost} ${styles.btnSm}`} onClick={() => setZones((z) => [...z, { name: "", fee: String(s.shippingFee), days: "", bostaCityId: "" }])}>
            + Add zone
          </button>
          <button type="button" className={`${styles.btnGhost} ${styles.btnSm}`} onClick={addEgypt}>
            + All Egypt governorates
          </button>
          {bosta && (
            <button type="button" className={`${styles.btnGhost} ${styles.btnSm}`} onClick={fillBostaPrices} disabled={loadingPrices}>
              {loadingPrices ? "Asking Bosta…" : "Fill in Bosta prices"}
            </button>
          )}
          {bosta && (
            <label className={styles.check}>
              <input type="checkbox" checked={withVat} onChange={(e) => setWithVat(e.target.checked)} />
              <span>Add 14% VAT</span>
            </label>
          )}
          {zones.length > 0 && (
            <button type="button" className={`${styles.btnDanger} ${styles.btnSm}`} onClick={() => window.confirm("Remove all zones?") && setZones([])}>
              Clear
            </button>
          )}
        </div>
      {priceMsg?.ok && <p className={styles.success} style={{ marginTop: 10 }}>{priceMsg.ok}</p>}
        {priceMsg?.error && <p className={styles.error} style={{ marginTop: 10 }}>{priceMsg.error}</p>}
      </section>

      <section className={styles.card}>
        <h2>Policies</h2>
        <div className={styles.stack}>
          <label className={styles.field}>
            <span>Shipping</span>
            <textarea name="shippingInfo" rows={3} defaultValue={s.brand.shippingInfo} />
            <small>Shown on every product page under “Shipping & returns”.</small>
          </label>
          <label className={styles.field}>
            <span>Returns & exchanges</span>
            <textarea name="returnsInfo" rows={3} defaultValue={s.brand.returnsInfo} placeholder="e.g. Exchanges within 14 days, unworn with tags." />
          </label>
        </div>
      </section>

      <div className={styles.saveBar}>
        <div className={styles.actions}>
          <button type="submit" className={styles.btn} disabled={pending}>
            {pending ? "Saving…" : "Save shipping"}
          </button>
          {state?.saved && !pending && <span className={styles.success}>Saved</span>}
          {state?.error && !pending && <span className={styles.error}>{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
