import type { Product } from "@/lib/catalog";

/** Material studies belong only to the option gallery, never to the room image. */
export function MaterialThumbnail({ product, className = "" }: { product: Product; className?: string }) {
  const family = product.category === "cabinets" || product.category === "islandFinish" || product.category === "perimeterFinish" ? "cabinet"
    : product.category === "flooring" ? "wood"
    : product.category.toLowerCase().includes("backsplash") ? "tile"
    : product.category.toLowerCase().includes("counter") ? "stone"
    : product.category === "sink" ? "sink"
    : product.category === "faucet" ? "metal" : "other";
  const signature = [...product.id.replace(/-(30|36|42)$/, "")].reduce((n, c) => n * 31 + c.charCodeAt(0) >>> 0, 7);
  return (
    <span
      aria-hidden="true"
      data-material={family}
      data-variation={signature % 7}
      data-style={product.id.replace(/-(30|36|42)$/, "")}
      className={`material-thumb block ${className}`}
      style={{ backgroundColor: product.swatch.startsWith("#") ? product.swatch : undefined, backgroundImage: product.swatch }}
    />
  );
}