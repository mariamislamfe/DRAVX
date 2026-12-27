import Link from "next/link";
import { readDB } from "@/server/db";
import { spinStats, type SpinRow } from "@/server/wheel";
import { DEFAULT_WHEEL } from "@/data/wheel";
import { WheelForm } from "@/components/admin/WheelForm";
import styles from "@/components/admin/Admin.module.css";

export const metadata = { title: "Spin wheel" };

function state(r: SpinRow, now: string) {
  if (r.used_at) return { label: "Used", s: "delivered" };
  if (r.expires_at <= now) return { label: "Expired", s: "cancelled" };
  return { label: "Not used", s: "pending" };
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo" });

export default async function WheelPage() {
  const [db, stats] = await Promise.all([readDB(), spinStats()]);
  const wheel = db.wheel ?? DEFAULT_WHEEL;
  const now = new Date().toISOString();
  const orderId = new Map(db.orders.map((o) => [o.number, o.id]));

  return (
    <>
      <header className={styles.head}>
        <div>
          <h1>Spin wheel</h1>
          <p>Visitors enter their email and spin for a code. Each code works for one order.</p>
        </div>
        <span className={styles.pill} data-s={wheel.enabled ? "delivered" : "off"}>
          {wheel.enabled ? "On" : "Off"}
        </span>
      </header>

      <div className={styles.stats}>
        <div className={`${styles.card} ${styles.stat}`}>
          <strong>{stats.spins}</strong>
          <span>Spins</span>
        </div>
        <div className={`${styles.card} ${styles.stat}`}>
          <strong>{stats.codes}</strong>
          <span>Codes won</span>
        </div>
        <div className={`${styles.card} ${styles.stat}`}>
          <strong>{stats.used}</strong>
          <span>Codes used</span>
        </div>
      </div>

      <WheelForm wheel={wheel} currency={db.settings.brand.currency} />

      <h2 className={styles.cardTitle} style={{ margin: "28px 0 12px" }}>
        Latest codes
      </h2>
      <div className={styles.tableWrap}>
        {stats.recent.length === 0 ? (
          <p className={styles.empty}>No codes won yet.</p>
        ) : (
          <table className={`${styles.table} ${styles.cards}`}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Status</th>
                <th>Email</th>
                <th>Prize</th>
                <th>Won</th>
                <th>Valid until</th>
                <th>Order</th>
              </tr>
            </thead>
            <tbody>
              {stats.recent.map((r) => {
                const st = state(r, now);
                const id = r.order_number ? orderId.get(r.order_number) : undefined;
                return (
                  <tr key={r.code}>
                    <td className="mono" dir="ltr" style={{ whiteSpace: "nowrap" }}>
                      {r.code}
                    </td>
                    <td className={styles.statusCell}>
                      <span className={styles.pill} data-s={st.s}>
                        {st.label}
                      </span>
                    </td>
                    <td data-label="Email" dir="ltr" style={{ overflowWrap: "anywhere" }}>
                      {r.email}
                    </td>
                    <td data-label="Prize">{r.label}</td>
                    <td data-label="Won">{day(r.created_at)}</td>
                    <td data-label="Valid until">{day(r.expires_at)}</td>
                    <td data-label="Order">
                      {id ? (
                        <Link href={`/admin/orders/${id}`} className={styles.rowLink}>
                          {r.order_number}
                        </Link>
                      ) : (
                        (r.order_number ?? "–")
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
