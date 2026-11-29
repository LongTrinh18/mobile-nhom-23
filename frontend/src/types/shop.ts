/** Data contract: shared by A (catalog), B (database adapter) and C (cart). */
export type Branch = {
  id: string;
  name: string;
  address?: string;
  /** Store coordinates, used to sort stores by distance from the customer (GPS). */
  latitude?: number | null;
  longitude?: number | null;
};

export type ProductVariant = {
  id: string;       // Primary key; unique per product/color/size
  productId: string;
  sku: string;      // Human-readable unique code
  size: string;
  color: string;
  /** product_variants.color_code, e.g. "black"; links the variant to its photos in product_media */
  colorCode?: string;
};

/** One product photo; colorCode null = shared by every colour. Sorted by product_media.sort_order. */
export type ProductImage = { colorCode: string | null; url: string };

export type CustomerAudience = 'men' | 'women' | 'kids' | 'baby';

export type Product = {
  id: string;
  name: string;
  description: string;
  category: string;
  categorySlug?: string;
  audience?: CustomerAudience | 'unisex';
  priceVnd: number; // Prices in integer VND, not decimals
  basePriceVnd?: number;
  createdAt?: string;
  imageUrl?: string;
  /** Average stars and number of reviews (product_rating_summary, file 12) */
  rating?: { avg: number; count: number };
  /** Every photo, per colour (see services/product-images.ts to pick the right one) */
  images?: ProductImage[];
  variants: ProductVariant[];
};

export type StockRow = {
  skuId: string;
  branchId: string;
  quantity: number;
};

export type Catalog = {
  source: 'mock' | 'supabase';
  branches: Branch[];
  products: Product[];
  stock: StockRow[];
};

/** Contract for C's cart screen and A's add-to-cart action. */
export type CartItem = {
  key: string; // Supabase cart row ID; demo uses skuId:branchId
  productId: string;
  productName: string;
  skuId: string;
  skuCode: string;
  size: string;
  color: string;
  branchId: string;
  branchName: string;
  imageUrl?: string;
  unitPriceVnd: number;
  quantity: number;
  maxAvailable: number; // UI-only snapshot at the selected pickup branch; re-check stock before real order
  bestAvailable?: number; // UI-only snapshot: most any single active store can supply (cap 10)
};

export function cartItemKey(skuId: string, branchId: string): string {
  return `${skuId}:${branchId}`;
}

export function formatVnd(value: number): string {
  // Shop style "₫149.000", the same as components/ui/Price. Intl support varies on native JS engines.
  return '₫' + Math.trunc(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
