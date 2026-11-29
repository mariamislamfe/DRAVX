"use client";

import { useActionState } from "react";
import { shipWithBosta } from "@/server/admin";
import styles from "./Admin.module.css";

/** One-click "Send to Bosta" from the orders list, using the area the customer picked at checkout. */
export function QuickShipButton({ orderId, number, codLabel }: { orderId: string; number: string; codLabel: string }) {
  const [state, action, pending] = useActionState(shipWithBosta.bind(null, orderId), {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Send ${number} to Bosta? Courier collects ${codLabel}.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="allowOpen" value="on" />
      <button type="submit" className={`${styles.btn} ${styles.btnSm}`} disabled={pending}>
        {pending ? "Sending…" : "Ship"}
      </button>
      {state?.error && !pending && <p className={styles.error}>{state.error}</p>}
    </form>
  );
}
