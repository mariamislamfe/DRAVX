import { formatPrice } from "@/config/brand";
import { salePrice, type Product } from "@/data/products";

/** The crossed-out "before sale" price next to a product's price. Renders nothing when not on sale. */
export function WasPrice({ product, off }: { product: Pick<Product, "price" | "compareAtPrice">; off?: (percent: number) => string }) {
  const sale = salePrice(product);
  if (!sale) return null;
  return (
    <>
      {" "}
      <s className="price-was">
        <span className="sr-only">was </span>
        {formatPrice(sale.was)}
      </s>
      {off && <span className="price-off">{off(sale.percentOff)}</span>}
    </>
  );
}
