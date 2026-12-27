"use client";

import { startTransition, useActionState, useState } from "react";
import { saveWheel } from "@/server/admin";
import { MAX_LABEL, MAX_SLICES, MIN_SLICES, prizeLabel, type PrizeType, type WheelSettings } from "@/data/wheel";
import { setCurrency } from "@/config/brand";
import styles from "./Admin.module.css";
import w from "./WheelForm.module.css";

type Row = { id: string; label: string; type: PrizeType; value: string; minSubtotal: string; weight: string };

export function WheelForm({ wheel, currency }: { wheel: WheelSettings; currency: string }) {
  setCurrency(currency);
  const [state, action, pending] = useActionState(saveWheel, {});
  const [rows, setRows] = useState<Row[]>(() =>
    wheel.slices.map((s) => ({ ...s, value: String(s.value || ""), minSubtotal: String(s.minSubtotal || ""), weight: String(s.weight) })),
  );
  // controlled, so a rejected save doesn't clear what was typed
  const [f, setF] = useState({
    enabled: wheel.enabled,
    title: wheel.title,
    text: wheel.text,
    delay: String(wheel.delay),
    validDays: String(wheel.validDays),
    againDays: String(wheel.againDays),
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const update = (id: string, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const weight = (r: Row) => Math.max(1, Math.round(Number(r.weight)) || 1);
  const total = rows.reduce((s, r) => s + weight(r), 0);
  const chance = (r: Row) => {
    const pct = (weight(r) / total) * 100;
    return `${pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)}%`;
  };

  return (
    <form
      className={styles.stack}
      // not action={action}: React resets the form after it, which unticks "Show the wheel" on screen
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="slices" value={JSON.stringify(rows)} />

      <section className={styles.card}>
        <div className={styles.stack}>
          <label className={styles.check}>
            <input type="checkbox" name="enabled" checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            Show the wheel on the store
          </label>
          <div className={styles.grid2} style={{ alignItems: "start" }}>
            <label className={styles.field}>
              <span>Title</span>
              <input name="title" maxLength={60} value={f.title} onChange={(e) => set({ title: e.target.value })} />
              <small>*Stars* set a word in the italic font</small>
            </label>
            <label className={styles.field}>
              <span>Text</span>
              <input name="text" maxLength={200} value={f.text} onChange={(e) => set({ text: e.target.value })} />
            </label>
          </div>
          <div className={styles.grid3} style={{ alignItems: "start" }}>
            <label className={styles.field}>
              <span>Opens after (seconds)</span>
              <input name="delay" type="number" min={0} max={120} required value={f.delay} onChange={(e) => set({ delay: e.target.value })} />
            </label>
            <label className={styles.field}>
              <span>Code valid for (days)</span>
              <input name="validDays" type="number" min={1} max={365} required value={f.validDays} onChange={(e) => set({ validDays: e.target.value })} />
            </label>
            <label className={styles.field}>
              <span>One spin per email every (days)</span>
              <input name="againDays" type="number" min={1} max={365} required value={f.againDays} onChange={(e) => set({ againDays: e.target.value })} />
              <small>Changes apply to past visitors too</small>
            </label>
          </div>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Prizes</h2>
        <p className={styles.muted}>A bigger chance number comes up more often. Visitors never see the chances. Codes already won keep the prize they were won with.</p>
        <ul className={w.rows}>
          {rows.map((r, i) => {
            const priced = r.type === "percent" || r.type === "fixed";
            return (
              <li key={r.id} className={w.row}>
                <label className={styles.field}>
                  <span>Prize</span>
                  <select value={r.type} onChange={(e) => update(r.id, { type: e.target.value as PrizeType })}>
                    <option value="percent">Percent off</option>
                    <option value="fixed">Amount off</option>
                    <option value="free_shipping">Free shipping</option>
                    <option value="none">No prize</option>
                  </select>
                </label>
                <label className={styles.field} data-off={!priced || undefined}>
                  <span>{r.type === "fixed" ? `Amount (${currency})` : "Percent"}</span>
                  <input
                    type="number"
                    min={0}
                    max={r.type === "percent" ? 100 : undefined}
                    step="0.01"
                    required={priced}
                    disabled={!priced}
                    value={priced ? r.value : ""}
                    onChange={(e) => update(r.id, { value: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  <span>Words on the wheel</span>
                  <input value={r.label} maxLength={MAX_LABEL} placeholder={prizeLabel({ type: r.type, value: Number(r.value) || 0 })} onChange={(e) => update(r.id, { label: e.target.value })} />
                </label>
                <label className={styles.field} data-off={r.type === "none" || undefined}>
                  <span>Minimum order</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    disabled={r.type === "none"}
                    value={r.type === "none" ? "" : r.minSubtotal}
                    onChange={(e) => update(r.id, { minSubtotal: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  <span>Chance · {chance(r)}</span>
                  <input type="number" min={1} max={1000} step={1} required value={r.weight} onChange={(e) => update(r.id, { weight: e.target.value })} />
                </label>
                <button
                  type="button"
                  className={w.remove}
                  disabled={rows.length <= MIN_SLICES}
                  onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}
                  aria-label={`Remove slice ${i + 1}`}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className={`${styles.btnGhost} ${styles.btnSm}`}
          disabled={rows.length >= MAX_SLICES}
          onClick={() => setRows((all) => [...all, { id: crypto.randomUUID(), label: "", type: "percent", value: "", minSubtotal: "", weight: "10" }])}
        >
          + Add prize
        </button>
      </section>

      <div className={styles.saveBar}>
        <div className={styles.actions}>
          <button type="submit" className={styles.btn} disabled={pending}>
            {pending ? "Saving…" : "Save wheel"}
          </button>
          {state?.saved && !pending && <span className={styles.success}>Saved</span>}
          {state?.error && !pending && <span className={styles.error}>{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
