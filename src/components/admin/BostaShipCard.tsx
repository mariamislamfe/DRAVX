"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { bostaPlaces, cancelBostaShipment, shipWithBosta, trackBostaShipment } from "@/server/admin";
import type { Shipment } from "@/data/schema";
import type { BostaCity, BostaDistrict, BostaScan } from "@/server/bosta";
import styles from "./Admin.module.css";

type Props = {
  orderId: string;
  shipment?: Shipment;
  /** What the customer typed at checkout; used to preselect the city and area. */
  placeHint: string;
  address: string;
  pieces: number;
  codLabel: string;
  canShip: boolean;
  /** Picked from Bosta's lists at checkout: then shipping is one click. */
  cityId?: string;
  districtId?: string;
};

/** Loose match for Arabic/English place names: no diacritics, alef/yaa/taa-marbuta folded. */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/^(ال|el\s?|al\s?)/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

function guess<T extends { id: string; name: string; nameAr: string }>(list: T[], hint: string) {
  const h = norm(hint);
  if (!h) return "";
  const hit = list.find((x) => [x.name, x.nameAr].some((n) => n && norm(n).length > 2 && h.includes(norm(n))));
  return hit?.id ?? "";
}

export function BostaShipCard(p: Props) {
  const [state, action, pending] = useActionState(shipWithBosta.bind(null, p.orderId), {});
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string>();
  const [track, setTrack] = useState<{ state?: string; scans?: BostaScan[] }>();
  const [cities, setCities] = useState<BostaCity[]>();
  const [districts, setDistricts] = useState<BostaDistrict[]>();
  const [cityId, setCityId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [placesError, setPlacesError] = useState<string>();
  const live = p.shipment && !p.shipment.cancelledAt ? p.shipment : undefined;
  const ready = !!(p.cityId && p.districtId);
  const [editing, setEditing] = useState(false);
  const showForm = !live && p.canShip && (!ready || editing);

  useEffect(() => {
    if (!showForm) return;
    let off = false;
    bostaPlaces().then((r) => {
      if (off) return;
      setPlacesError(r.error);
      setCities(r.cities ?? []);
      setCityId(p.cityId && r.cities?.some((c) => c.id === p.cityId) ? p.cityId : guess(r.cities ?? [], p.placeHint));
    });
    return () => {
      off = true;
    };
  }, [showForm, p.placeHint]);

  useEffect(() => {
    setDistricts(undefined);
    setDistrictId("");
    if (!cityId) return;
    let off = false;
    bostaPlaces(cityId).then((r) => {
      if (off) return;
      setPlacesError(r.error);
      setDistricts(r.districts ?? []);
      setDistrictId(p.districtId && r.districts?.some((d) => d.id === p.districtId) ? p.districtId : guess(r.districts ?? [], p.placeHint));
    });
    return () => {
      off = true;
    };
  }, [cityId, p.placeHint, p.cityId, p.districtId]);

  if (live) {
    return (
      <section className={`${styles.card} ${styles.noPrint}`}>
        <h2>Bosta</h2>
        <dl className={styles.kv}>
          <dt>Tracking no.</dt>
          <dd className={`${styles.num} mono`} dir="ltr">
            {live.trackingNumber}
          </dd>
          <dt>COD</dt>
          <dd className={styles.num} dir="ltr">
            {live.cod.toFixed(2)}
          </dd>
          {track?.state && (
            <>
              <dt>Status</dt>
              <dd>{track.state}</dd>
            </>
          )}
        </dl>
        {msg && <p className={styles.error}>{msg}</p>}
        {track?.scans && (
          <ol className={styles.timeline} style={{ marginTop: 12 }}>
            {track.scans.length ? (
              track.scans.map((s, i) => (
                <li key={i}>
                  <span>{s.desc}</span>
                  <span className={styles.muted}>{s.time ? new Date(s.time).toLocaleString() : ""}</span>
                </li>
              ))
            ) : (
              <li className={styles.muted}>No updates yet.</li>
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
                const r = await trackBostaShipment(p.orderId);
                setMsg(r.error);
                setTrack(r.error ? undefined : r);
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
              if (!window.confirm(`Cancel Bosta shipment ${live.trackingNumber}?`)) return;
              start(async () => setMsg((await cancelBostaShipment(p.orderId)).error));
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
      <h2>Send with Bosta</h2>
      {!p.canShip ? (
        <p className={styles.muted}>Connect Bosta in Integrations to send this order.</p>
      ) : ready && !editing ? (
        <form action={action} className={styles.stack}>
          <input type="hidden" name="allowOpen" value="on" />
          <dl className={styles.kv}>
            <dt>Area</dt>
            <dd>{p.placeHint}</dd>
            <dt>Address</dt>
            <dd>{p.address}</dd>
            <dt>Pieces</dt>
            <dd className={styles.num}>{p.pieces}</dd>
            <dt>Courier collects</dt>
            <dd className={styles.num} dir="ltr">
              {p.codLabel}
            </dd>
          </dl>
          {p.shipment?.cancelledAt && <p className={styles.muted}>Previous shipment {p.shipment.trackingNumber} was cancelled.</p>}
          {state?.error && !pending && <p className={styles.error}>{state.error}</p>}
          <div className={styles.actions}>
            <button type="submit" className={styles.btn} disabled={pending}>
              {pending ? "Sending…" : "Send to Bosta"}
            </button>
            <button type="button" className={`${styles.btnGhost} ${styles.btnSm}`} disabled={pending} onClick={() => setEditing(true)}>
              Edit details
            </button>
          </div>
        </form>
      ) : (
        <form action={action} className={styles.stack}>
          {p.placeHint && <p className={styles.muted}>Customer wrote: {p.placeHint}</p>}
          <label className={styles.field}>
            <span>City</span>
            <select name="cityId" required value={cityId} onChange={(e) => setCityId(e.target.value)} disabled={!cities}>
              <option value="">{cities ? "Choose…" : "Loading…"}</option>
              {cities?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.nameAr ? ` · ${c.nameAr}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Area</span>
            <select
              name="districtId"
              required
              value={districtId}
              onChange={(e) => setDistrictId(e.target.value)}
              disabled={!cityId || !districts}
            >
              <option value="">{!cityId ? "Choose the city first" : districts ? "Choose…" : "Loading…"}</option>
              {districts?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.nameAr ? ` · ${d.nameAr}` : ""}
                  {d.zone && d.zone !== d.name ? ` (${d.zone})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Address</span>
            <textarea name="address" required rows={2} defaultValue={p.address} />
          </label>
          <label className={styles.field}>
            <span>Landmark / building, floor, flat (optional)</span>
            <input name="landmark" />
          </label>
          <label className={styles.field}>
            <span>Pieces</span>
            <input name="pieces" type="number" min="1" max="50" defaultValue={p.pieces} inputMode="numeric" />
          </label>
          <label className={styles.check}>
            <input type="checkbox" name="allowOpen" defaultChecked />
            <span>Customer may open the package before paying</span>
          </label>
          <p className={styles.muted}>
            Courier collects: <span dir="ltr">{p.codLabel}</span>
          </p>
          {p.shipment?.cancelledAt && <p className={styles.muted}>Previous shipment {p.shipment.trackingNumber} was cancelled.</p>}
          {placesError && <p className={styles.error}>{placesError}</p>}
          {state?.error && !pending && <p className={styles.error}>{state.error}</p>}
          <button type="submit" className={styles.btn} disabled={pending || !districtId}>
            {pending ? "Sending…" : "Create Bosta shipment"}
          </button>
        </form>
      )}
    </section>
  );
}
