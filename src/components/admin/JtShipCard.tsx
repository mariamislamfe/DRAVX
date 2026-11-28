"use client";

import { useActionState, useState, useTransition } from "react";
import { cancelJTShipment, shipWithJT, trackJTShipment } from "@/server/admin";
import type { Shipment } from "@/data/schema";
import type { JtScan } from "@/server/jt";
import styles from "./Admin.module.css";

type Props = {
  orderId: string;
  shipment?: Shipment;
  /** Prefills from the checkout form; the admin can correct them. */
  prov: string;
  city: string;
  address: string;
  pieces: number;
  codLabel: string;
  canShip: boolean;
};

export function JtShipCard(p: Props) {
  const [state, action, pending] = useActionState(shipWithJT.bind(null, p.orderId), {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string>();
  const [scans, setScans] = useState<JtScan[]>();
  const live = p.shipment && !p.shipment.cancelledAt ? p.shipment : undefined;

  if (live) {
    return (
      <section className={`${styles.card} ${styles.noPrint}`}>
        <h2>J&T Express</h2>
        <dl className={styles.kv}>
          <dt>Waybill</dt>
          <dd className={`${styles.num} mono`}>{live.billCode}</dd>
          {live.sortingCode && (
            <>
              <dt>Sorting code</dt>
              <dd className="mono">{live.sortingCode}</dd>
            </>
          )}
          <dt>COD</dt>
          <dd className={styles.num}>{live.cod.toFixed(2)}</dd>
        </dl>
        {msg && <p className={styles.error}>{msg}</p>}
        {scans && (
          <ol className={styles.timeline} style={{ marginTop: 12 }}>
            {scans.length ? (
              scans.map((s, i) => (
                <li key={i}>
                  <span>{s.desc}</span>
                  <span className={styles.muted}>{s.time}</span>
                </li>
              ))
            ) : (
              <li className={styles.muted}>No scans yet.</li>
            )}
          </ol>
        )}
        <div className={styles.actions} style={{ marginTop: 12 }}>
          <button
            type="button"
            className={`${styles.btnGhost} ${styles.btnSm}`}
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await trackJTShipment(p.orderId);
                setMsg(r.error);
                setScans(r.scans);
              })
            }
          >
            {busy ? "…" : "Track"}
          </button>
          <button
            type="button"
            className={`${styles.btnDanger} ${styles.btnSm}`}
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Cancel J&T shipment ${live.billCode}?`)) return;
              start(async () => setMsg((await cancelJTShipment(p.orderId)).error));
            }}
          >
            Cancel shipment
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={`${styles.card} ${styles.noPrint}`}>
      <h2>Send to J&T Express</h2>
      {!p.canShip ? (
        <p className={styles.muted}>Connect J&T Express in Integrations to send this order.</p>
      ) : (
        <form action={action} className={styles.stack}>
          <label className={styles.field}>
            <span>Governorate</span>
            <input name="prov" required defaultValue={p.prov} placeholder="Cairo" />
          </label>
          <label className={styles.field}>
            <span>City / district</span>
            <input name="city" required defaultValue={p.city} placeholder="Nasr City" />
          </label>
          <label className={styles.field}>
            <span>Area (optional)</span>
            <input name="area" />
          </label>
          <label className={styles.field}>
            <span>Address</span>
            <textarea name="address" required rows={2} defaultValue={p.address} />
          </label>
          <div className={styles.actions}>
            <label className={styles.field}>
              <span>Weight (kg)</span>
              <input name="weight" type="number" step="0.1" min="0.1" max="50" defaultValue={1} inputMode="decimal" />
            </label>
            <label className={styles.field}>
              <span>Pieces</span>
              <input name="pieces" type="number" min="1" max="20" defaultValue={p.pieces} inputMode="numeric" />
            </label>
          </div>
          <p className={styles.muted}>Courier collects: {p.codLabel}</p>
          {p.shipment?.cancelledAt && <p className={styles.muted}>Previous waybill {p.shipment.billCode} was cancelled.</p>}
          {state?.error && !pending && <p className={styles.error}>{state.error}</p>}
          <button type="submit" className={styles.btn} disabled={pending}>
            {pending ? "Sending…" : "Create J&T shipment"}
          </button>
        </form>
      )}
    </section>
  );
}
