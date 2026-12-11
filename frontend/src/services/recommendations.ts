import type { Catalog, Product } from '../types/shop';

export type RecommendationRule = {
  antecedent_ids: string[];
  consequent_ids: string[];
  confidence: number;
  lift: number;
};

/** A rule applies only when EVERY antecedent is in the basket, not merely one. */
export function recommendProducts(catalog: Catalog, productIds: readonly string[], rules: readonly RecommendationRule[], limit = 4) {
  const seeds = new Set(productIds);
  const context = catalog.products.filter(product => seeds.has(product.id));
  const max = Math.max(0, Math.min(10, Math.trunc(limit)));
  if (!context.length || !max) return { source: 'fallback' as const, products: [] as Product[] };
  const branches = new Set(catalog.branches.map(branch => branch.id));
  const available = catalog.products.filter(product => !seeds.has(product.id) && product.variants.some(variant =>
    catalog.stock.some(row => row.skuId === variant.id && branches.has(row.branchId) && row.quantity > 0)));
  const byId = new Map(available.map(product => [product.id, product]));
  const ranked = [...rules].filter(rule => rule.antecedent_ids.length > 0
    && rule.antecedent_ids.every(id => seeds.has(id))
    && Number.isFinite(Number(rule.lift)) && Number(rule.lift) > 1
    && Number(rule.confidence) > 0 && Number(rule.confidence) <= 1)
    .sort((a, b) => Number(b.lift) - Number(a.lift) || Number(b.confidence) - Number(a.confidence)
      || a.consequent_ids.join(',').localeCompare(b.consequent_ids.join(',')));
  const ids = [...new Set(ranked.flatMap(rule => rule.consequent_ids))].filter(id => byId.has(id)).slice(0, max);
  if (ids.length) return { source: 'apriori' as const, products: ids.map(id => byId.get(id)!) };

  // With sparse order history, suggest in-stock outfits without claiming purchase evidence.
  const sameAudience = (product: Product) => !product.audience || product.audience === 'unisex'
    || context.some(seed => !seed.audience || seed.audience === 'unisex' || seed.audience === product.audience);
  const candidates = available.filter(sameAudience);
  const complement = (product: Product) => context.some(seed => seed.category !== product.category) ? 1 : 0;
  candidates.sort((a, b) => complement(b) - complement(a)
    || (b.rating?.count ?? 0) - (a.rating?.count ?? 0) || a.id.localeCompare(b.id));
  return { source: 'fallback' as const, products: candidates.slice(0, max) };
}
