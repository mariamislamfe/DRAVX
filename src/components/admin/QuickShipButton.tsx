"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { BostaShipCard } from "./BostaShipCard";
import styles from "./Admin.module.css";

/**
 * "Ship" in the orders list: opens a small popup to check the order and send it to Bosta,
 * without leaving the list. The popup is the same card as on the order page.
 */
export function QuickShipButton({ number, ...card }: { number: string } & ComponentProps<typeof BostaShipCard>) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);

  return (
    <>
      <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setOpen(true)}>
        Ship
      </button>
      <dialog
        ref={ref}
        className={styles.dialog}
        aria-label={`Ship order ${number}`}
        onClose={() => setOpen(false)}
        // click on the backdrop closes it
        onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      >
        {open && (
          <>
            <div className={styles.dialogHead}>
              <strong dir="ltr">{number}</strong>
              <button type="button" className={`${styles.btnGhost} ${styles.btnSm}`} onClick={() => ref.current?.close()} aria-label="Close">
                ✕
              </button>
            </div>
            {/* mounted only while open, so the list doesn't load Bosta's areas for every row */}
            <BostaShipCard {...card} />
          </>
        )}
      </dialog>
    </>
  );
}
