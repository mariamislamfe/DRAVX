"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useText } from "@/lib/catalog";
import { useUI } from "@/lib/store";
import { hasSpun, wheelSeen } from "@/lib/wheel";
import type { PublicWheel } from "@/data/wheel";
import styles from "./Wheel.module.css";

// downloaded only when it opens
const WheelDialog = dynamic(() => import("./WheelDialog"), { ssr: false });

/** Never in the way of someone paying or drawing a design. */
const QUIET = /^\/(checkout|order|customize)(\/|$)/;

export function WheelLauncher({ wheel }: { wheel: PublicWheel }) {
  const t = useText();
  const path = usePathname();
  const ready = useUI((s) => s.phase === "ready");
  const busy = useUI((s) => s.cartOpen || s.menuOpen);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const quiet = QUIET.test(path);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!ready || quiet) return;
    setShown(true);
    if (busy || open || wheelSeen() || hasSpun(wheel.againDays)) return;
    const id = setTimeout(() => {
      // another popup (size guide, photo zoom) is up: leave it, the side tab is there
      if (document.documentElement.style.overflow === "hidden") return;
      wheelSeen(true);
      setOpen(true);
    }, wheel.delay * 1000);
    return () => clearTimeout(id);
  }, [ready, quiet, busy, open, wheel.delay, wheel.againDays]);

  if (quiet || !shown) return null;
  return (
    <>
      <button
        type="button"
        className={styles.launch}
        onClick={() => {
          wheelSeen(true);
          setOpen(true);
        }}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
        </svg>
        <span className="mono">{t("wheel.open")}</span>
      </button>
      {open && <WheelDialog wheel={wheel} onClose={close} />}
    </>
  );
}
