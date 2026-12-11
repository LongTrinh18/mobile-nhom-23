export type AdminCategory = { id: string; name: string; size_type: 'letter' | 'waist' | 'height'; customer_group: string };
export type AdminProductVariant = {
  id: string; product_id?: string; sku: string; color_code: string; color_name: string; size: string;
  is_active: boolean; has_transactions?: boolean;
};
export type AdminProductImage = {
  id: string; product_id?: string; path: string; bucket: 'product-images'; color_code: string | null;
  sort_order: number; source_url: string | null; license: string | null; is_active?: boolean;
};
export type AdminProduct = {
  id: string; code: string; name: string; description: string | null; material: string | null;
  category_id: string; customer_group: string; fit: 'regular' | 'slim' | 'oversize';
  base_price: number; sale_price: number | null; is_active: boolean; version: number; created_at: string;
  has_transactions: boolean; variants: AdminProductVariant[]; media: AdminProductImage[];
};
export type AdminProductRow = Pick<AdminProduct, 'id' | 'code' | 'name' | 'base_price' | 'sale_price' | 'is_active'> & {
  category_name: string; variant_count: number; active_variant_count: number; image_path: string | null;
};
export type ProductDraft = {
  id: string; code: string; name: string; description: string; material: string;
  category_id: string; fit: AdminProduct['fit']; base_price: string; sale_price: string; is_active: boolean;
  variants: AdminProductVariant[]; media: AdminProductImage[];
};
