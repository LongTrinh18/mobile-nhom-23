import { mockCatalog } from '../data/mock-catalog';
import { getCategoryAudience } from '../data/customer-groups';
import { supabase } from '../lib/supabase';
import type { Branch, Catalog, Product, ProductImage, ProductVariant, StockRow } from '../types/shop';

type CategoryDb = {
  id: string;
  name: string;
  slug?: string;
  gender?: string;
  customer_group?: string;
};
type ProductDb = {
  id: string;
  name: string;
  description: string | null;
  category_id: string;
  base_price: number;
  sale_price: number | null;
  created_at: string;
};
type VariantDb = {
  id: string;
  product_id: string;
  sku: string;
  size: string;
  color_name: string;
  color_code: string;
};
type BranchDb = {
  id: string;
  name: string;
  address: string;
  latitude: number | string | null;
  longitude: number | string | null;
};
type InventoryDb = {
  variant_id: string;
  branch_id: string;
  quantity: number;
  reserved_quantity: number;
};
type MediaDb = {
  product_id: string;
  color_code: string | null;
  media_type: 'image' | 'video';
  bucket: string;
  path: string;
  sort_order: number;
};

/**
 * Adapter following ERD_App_quan_ao.drawio and Thiet_ke_du_lieu_App_quan_ao.xlsx.
 * Keep the UI contract stable (Product, ProductVariant, StockRow in types/shop.ts).
 * B must first deploy these tables, seed data, grant SELECT and configure RLS.
 * Product images require a publicly readable Storage bucket (e.g. product-images).
 */
export async function getCatalog(): Promise<Catalog> {
  const client = supabase;
  if (!client) return mockCatalog;

  const [p, v, b, i, c, m, r] = await Promise.all([
    client.from('products')
      .select('id,name,description,category_id,base_price,sale_price,created_at')
      .eq('is_active', true).order('name'),
    client.from('product_variants')
      .select('id,product_id,sku,size,color_name,color_code')
      .eq('is_active', true),
    client.from('branches')
      .select('id,name,address,latitude,longitude').eq('is_active', true).order('name'),
    client.from('inventory')
      .select('variant_id,branch_id,quantity,reserved_quantity'),
    client.from('categories')
      .select('*'),
    client.from('product_media')
      .select('product_id,color_code,media_type,bucket,path,sort_order')
      .eq('media_type', 'image').order('sort_order'),
    // stars per product (file 12); optional: the catalog still loads before that migration is run
    client.from('product_rating_summary').select('product_id,review_count,rating_avg'),
  ]);

  for (const [table, result] of [
    ['products', p],
    ['product_variants', v],
    ['branches', b],
    ['inventory', i],
    ['categories', c],
    ['product_media', m],
  ] as const) {
    if (result.error) {
      throw new Error(`${table}: ${result.error.message}. Kiểm tra SQL schema, GRANT SELECT va RLS cua B.`);
    }
  }

  const rawProducts = (p.data ?? []) as ProductDb[];
  const rawVariants = (v.data ?? []) as VariantDb[];
  const rawBranches = (b.data ?? []) as BranchDb[];
  const rawInventory = (i.data ?? []) as InventoryDb[];
  const rawCategories = (c.data ?? []) as CategoryDb[];
  const rawMedia = (m.data ?? []) as MediaDb[];
  const ratings = new Map(((r.error ? [] : r.data) ?? []).map(row => [row.product_id as string,
    { avg: Number(row.rating_avg), count: Number(row.review_count) }]));

  const categoriesById = new Map(rawCategories.map(item => [item.id, item]));
  const variantsByProduct: Record<string, ProductVariant[]> = {};
  for (const variant of rawVariants) {
    const item: ProductVariant = {
      id: variant.id,
      productId: variant.product_id,
      sku: variant.sku,
      size: variant.size,
      color: variant.color_name,
      colorCode: variant.color_code,
    };
    (variantsByProduct[item.productId] ??= []).push(item);
  }

  // Cover photo: prefer common media when available, otherwise the first image in sort order.
  // Every photo is also kept per colour so cards, the detail gallery, cart and orders show the chosen colour.
  const coverMedia = new Map<string, MediaDb>();
  const imagesByProduct = new Map<string, ProductImage[]>();
  const publicUrl = (media: MediaDb) => client.storage.from(media.bucket).getPublicUrl(media.path).data.publicUrl;
  for (const media of rawMedia) {
    if (!media.path) continue;
    const list = imagesByProduct.get(media.product_id) ?? [];
    list.push({ colorCode: media.color_code, url: publicUrl(media) });
    imagesByProduct.set(media.product_id, list);
    const current = coverMedia.get(media.product_id);
    if (!current || (current.color_code !== null && media.color_code === null)) {
      coverMedia.set(media.product_id, media);
    }
  }

  const products: Product[] = rawProducts.map(product => {
    const media = coverMedia.get(product.id);
    const imageUrl = media ? publicUrl(media) : undefined;
    return {
      id: product.id,
      name: product.name,
      description: product.description ?? '',
      category: categoriesById.get(product.category_id)?.name ?? 'Khác',
      categorySlug: categoriesById.get(product.category_id)?.slug,
      audience: getCategoryAudience(categoriesById.get(product.category_id) ?? {}),
      priceVnd: product.sale_price ?? product.base_price,
      basePriceVnd: product.base_price,
      createdAt: product.created_at,
      imageUrl,
      images: imagesByProduct.get(product.id) ?? [],
      rating: ratings.get(product.id),
      variants: variantsByProduct[product.id] ?? [],
    };
  });

  const branches: Branch[] = rawBranches.map(branch => ({
    id: branch.id,
    name: branch.name,
    address: branch.address,
    // numeric columns can arrive as strings; keep null when a store has no coordinates
    latitude: branch.latitude == null ? null : Number(branch.latitude),
    longitude: branch.longitude == null ? null : Number(branch.longitude),
  }));

  // The UI's StockRow.quantity holds AVAILABLE stock, not physical stock.
  // Never expose write operations on inventory from the mobile client.
  const stock: StockRow[] = rawInventory.map(row => ({
    skuId: row.variant_id,
    branchId: row.branch_id,
    quantity: Math.max(0, Number(row.quantity) - Number(row.reserved_quantity)),
  }));

  return { source: 'supabase', products, branches, stock };
}

export function getStock(catalog: Catalog, skuId: string, branchId: string): number {
  return Math.max(0,
    catalog.stock.find(item => item.skuId === skuId && item.branchId === branchId)?.quantity ?? 0,
  );
}

export type AlternativeBranchSuggestion = {
  branchId: string;
  branchName: string;
  branchAddress?: string;
  availableQuantity: number;
  canFulfillAll: boolean;
};

export function findAlternativeBranches(
  catalog: Catalog,
  skuId: string,
  requestedQuantity: number,
  currentBranchId: string,
): AlternativeBranchSuggestion[] {
  return catalog.branches
    .filter(branch => branch.id !== currentBranchId)
    .map(branch => {
      const availableQuantity = getStock(catalog, skuId, branch.id);
      return {
        branchId: branch.id,
        branchName: branch.name,
        branchAddress: branch.address,
        availableQuantity,
        canFulfillAll: availableQuantity >= requestedQuantity,
      };
    })
    .filter(b => b.availableQuantity > 0)
    .sort((a, b) => b.availableQuantity - a.availableQuantity);
}
