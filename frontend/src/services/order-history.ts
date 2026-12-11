import type { OrderCatalogSnapshot } from '../api/types';

type HistoricalLine = OrderCatalogSnapshot & {
  variant?: { sku?: string; color_code?: string; color_name?: string; size?: string; product?: { code?: string; name?: string } | null } | null;
};
/** Historical labels remain usable even when catalog RLS hides a discontinued SKU/product. */
export function withOrderSnapshot<T extends HistoricalLine>(line: T): T {
  if (!line.product_name_snapshot) return line;
  return { ...line, variant: {
    ...line.variant, sku: line.sku_snapshot ?? line.variant?.sku,
    color_code: line.color_code_snapshot ?? line.variant?.color_code,
    color_name: line.color_name_snapshot ?? line.variant?.color_name, size: line.size_snapshot ?? line.variant?.size,
    product: { ...line.variant?.product, code: line.product_code_snapshot ?? line.variant?.product?.code, name: line.product_name_snapshot },
  } } as T;
}
