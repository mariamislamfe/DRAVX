import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readDB } from "@/server/db";
import { makeT } from "@/data/content";
import { formatPrice, setCurrency, whatsappUrl } from "@/config/brand";
import { Rich } from "@/components/brand/Rich";
import { TransitionLink } from "@/components/transition/TransitionLink";
import styles from "./OrderDone.module.css";

export const metadata: Metadata = { title: "Thank you", robots: { index: false, follow: false } };

/**
 * Thank-you page after checkout. The link carries the order's random id (not its
 * number), so only the buyer has it. Everything shown is read from the saved order.
 */
export default async function OrderDonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await readDB();
  const o = /^[\w-]{10,64}$/.test(id) ? db.orders.find((x) => x.id === id) : undefined;
  if (!o) notFound();

  setCurrency(db.settings.brand?.currency);
  const t = makeT(db.settings.text);
  const payment = o.payment ?? "cod";
  const payDetails = payment !== "cod" ? db.settings.payments?.[payment]?.details : undefined;
  const pieces = o.items.reduce((n, i) => n + i.qty, 0);
  const wa = whatsappUrl(db.settings.brand?.whatsapp ?? "");
  const placed = new Date(o.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className={`${styles.page} on-paper`}>
      <div className={`${styles.inner} wrap`}>
        <section className={styles.main} role="status">
          <span className={styles.check} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <p className="mono">
            <span dir="ltr">{t("co.doneOrder", { number: o.number })}</span> · {placed}
          </p>
          <h1 className="display">
            <Rich text={t("co.doneTitle")} />
          </h1>
          <p className={styles.lead}>{t("co.doneLead")}</p>

          <div className={styles.pay}>
            <p className="mono">{t("co.donePaymentTitle")}</p>
            <p>
              <strong>{t(`pay.${payment}`)}</strong>
              {" · "}
              {payment === "cod" ? t("co.donePayCod") : t("co.donePayOther", { total: formatPrice(o.total), method: t(`pay.${payment}`).toLowerCase() })}
            </p>
            {payDetails && <p className={styles.payDetails}>{payDetails}</p>}
          </div>

          <div className={styles.block}>
            <p className="mono">{t("co.doneNext")}</p>
            <ol className={styles.steps}>
              <li>{t("co.doneStep1")}</li>
              <li>{t("co.doneStep2")}</li>
              <li>{t("co.doneStep3")}</li>
            </ol>
          </div>

          <p className={styles.keep}>
            {t("co.doneKeep")}{" "}
            <strong className="mono" dir="ltr">
              {o.number}
            </strong>
          </p>

          <div className={styles.actions}>
            <TransitionLink href="/shop" className="btn btn--ink">
              {t("co.doneShop")}
            </TransitionLink>
            {wa && (
              <a
                href={`${wa}?text=${encodeURIComponent(o.number)}`}
                className={`mono link-u ${styles.help}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("co.doneHelp")}
              </a>
            )}
          </div>
        </section>

        <aside className={styles.summary} aria-label={t("co.doneItems")}>
          <p className="mono">
            {t("co.doneItems")} · {pieces}
          </p>
          <ul className={styles.items}>
            {o.items.map((it, i) => {
              const meta = [it.colorName, it.variantLabel, it.size && `Size ${it.size}`, it.custom && "Custom design"].filter(Boolean).join(" · ");
              return (
                <li key={i}>
                  {it.image ? <img src={it.image} alt="" width={64} height={80} loading="lazy" decoding="async" /> : <span className={styles.noImg} />}
                  <span className={styles.itemText}>
                    <span className={styles.itemName}>{it.name}</span>
                    {meta && <small className="mono">{meta}</small>}
                    <small className="mono">
                      <span dir="ltr">{formatPrice(it.unitPrice)}</span> × {it.qty}
                    </small>
                  </span>
                  <span dir="ltr">{formatPrice(it.unitPrice * it.qty)}</span>
                </li>
              );
            })}
          </ul>
          <div className={styles.sub}>
            <span className="mono">{t("co.subtotal")}</span>
            <span dir="ltr">{formatPrice(o.subtotal)}</span>
          </div>
          {o.discount && o.discount.amount > 0 && (
            <div className={styles.sub}>
              <span className="mono">
                {t("co.discount")} · {o.discount.code}
              </span>
              <span dir="ltr">−{formatPrice(o.discount.amount)}</span>
            </div>
          )}
          <div className={styles.sub}>
            <span className="mono">{t("co.shipping")}</span>
            <span dir="ltr">{o.shipping === 0 ? t("co.free") : formatPrice(o.shipping)}</span>
          </div>
          <div className={styles.total}>
            <span className="mono">{t("co.total")}</span>
            <span className="display" dir="ltr">
              {formatPrice(o.total)}
            </span>
          </div>

          <div className={styles.delivery}>
            <p className="mono">{t("co.doneDelivery")}</p>
            <p>
              <strong>{o.customer.name}</strong>
              <br />
              <span dir="ltr">{o.customer.phone}</span>
              <br />
              {o.customer.city}
              <br />
              {o.customer.address}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
