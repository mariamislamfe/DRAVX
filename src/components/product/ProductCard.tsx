"use client";

import { WasPrice } from "@/components/product/WasPrice";
import { useEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { useCart } from "@/lib/store";
import { flyToCart } from "@/lib/fly";
import { track } from "@/lib/pixel";
import { useCatalog } from "@/lib/catalog";
import { type Product, type Size, soldOutFor } from "@/data/products";
import { useText, worldLabel } from "@/lib/catalog";
import { formatPrice } from "@/config/brand";
import { TransitionLink } from "@/components/transition/TransitionLink";
import { ProductVisual } from "./ProductVisual";
import styles from "./ProductCard.module.css";

export function productTransition(p: Product) {
  return { label: p.shortName, tone: p.world === "daydream" ? ("concrete" as const) : ("blue" as const) };
}

/** `compact`: on phones the card shrinks to fit two per row (no quick-add; tap opens the product). */
export function ProductCard({ product, index = 0, priority, compact }: { product: Product; index?: number; priority?: boolean; compact?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const media = useRef<HTMLAnchorElement>(null);
  const add = useCart((s) => s.add);
  const [added, setAdded] = useState<Size | null>(null);
  const [flipped, setFlipped] = useState(false);
  const t = useText();
  const currency = useCatalog().settings.brand.currency;

  // subtle 3D tilt toward the pointer
  useEffect(() => {
    const el = media.current;
    if (!el || !window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
    const rx = gsap.quickTo(el, "rotationX", { duration: 0.6, ease: "power3" });
    const ry = gsap.quickTo(el, "rotationY", { duration: 0.6, ease: "power3" });
    gsap.set(el, { transformPerspective: 900 });
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ry(((e.clientX - r.left) / r.width - 0.5) * 8);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 8);
    };
    const leave = () => (rx(0), ry(0));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  const quickAdd = (size: Size, btn: HTMLElement) => {
    add({ slug: product.slug, size, variant: product.printVariants?.[0]?.id, color: product.colors?.[0]?.id });
    flyToCart(btn, product.world === "daydream" ? "#ff5b1f" : "#2d6bff");
    track("AddToCart", { content_ids: [product.slug], content_name: product.name, content_type: "product", value: product.price, currency });
    setAdded(size);
    window.setTimeout(() => setAdded(null), 1600);
  };


  return (
    <article ref={ref} className={styles.card} data-world={product.world} data-compact={compact || undefined}>
      <div className={styles.mediaWrap}>
      <TransitionLink
        ref={media}
        href={`/product/${product.slug}`}
        className={styles.media}
        data-flipped={flipped ? "1" : undefined}
        transition={productTransition(product)}
        data-cursor="View"
        aria-label={`${product.name}, ${formatPrice(product.price)}${product.compareAtPrice && product.compareAtPrice > product.price ? `, was ${formatPrice(product.compareAtPrice)}` : ""}`}
      >
        <div className={styles.layer}>
          <ProductVisual product={product} kind="front" priority={priority} sizes="(max-width: 700px) 100vw, 45vw" />
        </div>
        <div className={`${styles.layer} ${styles.back}`}>
          <ProductVisual product={product} kind="back" sizes="(max-width: 700px) 100vw, 45vw" tag={false} />
        </div>
        <span className={`${styles.index} mono`}>
          {String(index + 1).padStart(2, "0")} / {worldLabel(t, product.world)}
        </span>
        {product.badge && <span className={`${styles.badge} tag ${product.world === "nightshift" ? "tag--blue" : ""}`}>{product.badge}</span>}
        <span className={`${styles.turn} hand`} aria-hidden="true">
          {t("card.hover")}
        </span>
      </TransitionLink>
      <button
        type="button"
        className={`${styles.flip} mono`}
        aria-pressed={flipped}
        onClick={() => setFlipped((f) => !f)}
      >
        {flipped ? t("card.front") : t("card.back")} ↻
      </button>
      </div>

      <div className={styles.info}>
        <div>
          <h3 className={`${styles.name} display`}>
            <TransitionLink href={`/product/${product.slug}`} transition={productTransition(product)}>
              {product.name}
            </TransitionLink>
          </h3>
          <p className={`${styles.meta} mono`}>
            {product.colors && product.colors.length > 1 ? t("card.colours", { n: product.colors.length }) : product.colorName}
            {product.printVariants?.length ? ` · ${t("card.prints", { n: product.printVariants.length })}` : ""}
          </p>
        </div>
        <p className={`${styles.price} display`}>
          {formatPrice(product.price)}
          <WasPrice product={product} />
        </p>
      </div>

      <div className={styles.quick} role="group" aria-label={`Quick add ${product.name}`}>
        <span className={`${styles.quickLabel} mono`}>{added ? t("card.added", { size: added }) : t("card.quick")}</span>
        <div className={styles.sizes}>
          {product.sizes.map((s) => {
            const out = soldOutFor(product, product.colors?.[0]?.id).includes(s);
            return (
              <button
                key={s}
                type="button"
                className={`${styles.size} mono`}
                disabled={out}
                data-added={added === s ? "1" : undefined}
                onClick={(e) => quickAdd(s, e.currentTarget)}
                aria-label={out ? `${s}, sold out` : `Add size ${s} to bag`}
              >
                {s}
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );
}
