"use client";

import { useEffect, useRef, useState } from "react";
import { formatPrice } from "@/config/brand";
import { plain } from "@/data/content";
import { nextSpin, type PublicWheel, type SpinResult } from "@/data/wheel";
import { useText } from "@/lib/catalog";
import { prefersReducedMotion } from "@/lib/gsap";
import { hasSpun, savedSpin, saveSpin, type SavedSpin } from "@/lib/wheel";
import { Rich } from "@/components/brand/Rich";
import { lockScroll } from "@/components/motion/SmoothScroll";
import { TransitionLink } from "@/components/transition/TransitionLink";
import styles from "./Wheel.module.css";

const SPIN_MS = 4600;
/** [slice, text]; neighbours always differ, including the last next to the first. */
const COLORS = [
  ["var(--blue)", "var(--paper)"],
  ["var(--paper)", "var(--ink)"],
  ["var(--crayon-orange)", "var(--ink)"],
  ["var(--ink-3)", "var(--paper)"],
  ["var(--crayon-yellow)", "var(--ink)"],
];
const colorOf = (i: number, n: number) => COLORS[i === n - 1 && i % COLORS.length === 0 ? 1 : i % COLORS.length];

const at = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`;
};

export default function WheelDialog({ wheel, onClose }: { wheel: PublicWheel; onClose: () => void }) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SavedSpin | null>(() => (hasSpun(wheel.againDays) ? savedSpin() : null));
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [copied, setCopied] = useState(false);
  const locked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { slices } = wheel;
  const step = 360 / slices.length;

  useEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    lockScroll(true);
    return () => {
      clearTimeout(timer.current);
      lockScroll(false);
    };
  }, []);

  const spin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked.current) return; // state is too late for a fast double click
    locked.current = true;
    setBusy(true);
    setError("");
    let r: SpinResult;
    try {
      r = await (await fetch("/api/wheel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) })).json();
    } catch {
      r = { ok: false, error: t("wheel.error") };
    }
    if (!r.ok) {
      setError(r.error);
      locked.current = false;
      setBusy(false);
      return;
    }
    // kept before the wheel turns: closing early doesn't lose the code
    saveSpin(r);
    const i = slices.findIndex((s) => s.id === r.sliceId);
    const show = () => {
      setResult(r);
      setBusy(false);
    };
    // prizes changed since the page loaded, or motion is off: go straight to the answer
    if (i < 0 || prefersReducedMotion()) return show();
    setTurn(360 * 6 - (i + 0.5) * step + (Math.random() - 0.5) * step * 0.6);
    timer.current = setTimeout(show, SPIN_MS + 250);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result!.code!);
      setCopied(true);
    } catch {} // blocked: the code can still be selected
  };

  const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const until = result && day(new Date(result.expiresAt));

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} on-paper`}
      aria-labelledby="wheel-title"
      data-lenis-prevent
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
    >
      <div className={styles.inner}>
        <button type="button" className={styles.close} onClick={() => dialog.current?.close()} aria-label={plain(t("wheel.close"))}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 5l14 14M19 5 5 19" />
          </svg>
        </button>

        <div className={styles.stage}>
          <svg className={styles.wheel} viewBox="-104 -104 208 208" role="img" aria-label={slices.map((s) => s.label).join(", ")}>
            <g className={styles.disc} style={{ transform: `rotate(${turn}deg)`, transitionDuration: `${SPIN_MS}ms` }}>
              {slices.map((s, i) => {
                const [bg, fg] = colorOf(i, slices.length);
                const size = Math.min(10.5, step * 0.36, 66 / (Math.max(4, s.label.length) * 0.5));
                return (
                  <g key={s.id}>
                    <path d={`M0 0L${at(i * step, 100)}A100 100 0 ${step > 180 ? 1 : 0} 1 ${at((i + 1) * step, 100)}Z`} fill={bg} />
                    <text
                      transform={`rotate(${(i + 0.5) * step - 90}) translate(60 0)`}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={size}
                      fill={fg}
                    >
                      {s.label}
                    </text>
                  </g>
                );
              })}
              <circle r="100" fill="none" stroke="var(--ink)" strokeWidth="4" />
            </g>
            <circle r="15" fill="var(--ink)" />
            <circle r="4" fill="var(--paper)" />
            <path d="M-9 -104H9L0 -84Z" fill="var(--ink)" stroke="var(--paper)" strokeWidth="2" strokeLinejoin="round" />
          </svg>
        </div>

        <div className={styles.side} aria-live="polite">
          {!result ? (
            <>
              <h2 id="wheel-title" className={`${styles.title} display`} dir="auto">
                <Rich text={wheel.title} />
              </h2>
              {wheel.text && <p dir="auto">{wheel.text}</p>}
              <form className={styles.form} onSubmit={spin}>
                <label>
                  <span className="mono">{t("wheel.email")}</span>
                  <input
                    type="email"
                    dir="ltr"
                    required
                    maxLength={160}
                    autoComplete="email"
                    inputMode="email"
                    placeholder={t("ft.placeholder")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    readOnly={busy}
                  />
                </label>
                <button type="submit" className="btn btn--ink btn--block" disabled={busy}>
                  {busy ? t("wheel.spinning") : t("wheel.spin")}
                </button>
                <p className={styles.next}>{t("wheel.emailNote")}</p>
              </form>
              {error && (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              )}
            </>
          ) : (
            <>
              <h2 id="wheel-title" className={`${styles.title} display`} dir="auto">
                <Rich text={result.code ? t("wheel.won", { prize: result.label }) : t("wheel.lost")} />
              </h2>
              {!result.code ? (
                <p>{t("wheel.lostText")}</p>
              ) : result.used ? (
                <p>{t("wheel.used")}</p>
              ) : (
                <>
                  <div className={styles.code}>
                    <strong dir="ltr">{result.code}</strong>
                    <button type="button" className="mono" onClick={copy}>
                      {copied ? t("wheel.copied") : t("wheel.copy")}
                    </button>
                  </div>
                  <p>
                    {t("wheel.once", { date: until! })} {result.minSubtotal > 0 && t("wheel.min", { price: formatPrice(result.minSubtotal) })} {t("wheel.auto")}
                  </p>
                </>
              )}
              <TransitionLink href="/shop" className="btn btn--ink btn--block" onClick={() => dialog.current?.close()}>
                {t("wheel.shop")}
              </TransitionLink>
              <p className={styles.next}>{t("wheel.again", { date: day(nextSpin(result.spunAt, wheel.againDays)) })}</p>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
