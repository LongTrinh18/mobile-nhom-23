import { db } from './client';
import { unwrap } from './errors';
import { uuidv4 } from '../lib/uuid';
import { validateCatalogImage } from '../services/admin-products';
import type { AdminCategory, AdminProduct, AdminProductImage, AdminProductRow } from '../types/admin-products';
import type { AdminPage } from '../types/admin';

export async function getAdminProductOptions(): Promise<AdminCategory[]> {
  return unwrap(await db().rpc('get_admin_product_options')) as AdminCategory[];
}
export async function getAdminProducts(search: string, active: boolean | null, offset: number): Promise<AdminPage<AdminProductRow>> {
  return unwrap(await db().rpc('get_admin_products', { p_search: search || null, p_active: active, p_limit: 25, p_offset: offset })) as AdminPage<AdminProductRow>;
}
export async function getAdminProduct(id: string): Promise<AdminProduct> {
  return unwrap(await db().rpc('get_admin_product', { p_product_id: id })) as AdminProduct;
}
export async function saveAdminProduct(payload: { product: object; variants: object[]; media: object[] }, version: number | null): Promise<AdminProduct> {
  return unwrap(await db().rpc('admin_save_product', {
    p_product: payload.product, p_variants: payload.variants, p_media: payload.media, p_expected_version: version,
  })) as AdminProduct;
}
export async function uploadProductImage(productId: string, file: File, sortOrder: number): Promise<AdminProductImage> {
  const extension = await validateCatalogImage(file);
  const id = uuidv4(), path = 'products/' + productId + '/' + id + '.' + extension;
  const { error } = await db().storage.from('product-images').upload(path, file, {
    contentType: file.type, cacheControl: '31536000', upsert: false,
  });
  if (error) throw new Error('Không tải được ảnh. Vui lòng kiểm tra kết nối và thử lại.');
  // Keep uploaded objects on an ambiguous save failure; retry never removes an existing photo.
  return { id, path, bucket: 'product-images', color_code: null, sort_order: sortOrder, source_url: null, license: null };
}
