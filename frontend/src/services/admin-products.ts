import type { AdminCategory, AdminProduct, ProductDraft } from '../types/admin-products';
import { uuidv4 } from '../lib/uuid';

export function productDraft(product?: AdminProduct): ProductDraft {
  return product ? {
    id: product.id, code: product.code, name: product.name, description: product.description ?? '',
    material: product.material ?? '', category_id: product.category_id, fit: product.fit,
    base_price: String(product.base_price), sale_price: product.sale_price == null ? '' : String(product.sale_price),
    is_active: product.is_active, variants: product.variants.map(item => ({ ...item })), media: product.media.map(item => ({ ...item })),
  } : { id: uuidv4(), code: '', name: '', description: '', material: '', category_id: '', fit: 'regular',
    base_price: '', sale_price: '', is_active: false, variants: [], media: [] };
}
export function catalogSizes(category?: AdminCategory): string[] {
  if (category?.size_type === 'waist') return Array.from({ length: 9 }, (_, index) => String(28 + index));
  if (category?.size_type === 'height') return Array.from({ length: 101 }, (_, index) => String(60 + index));
  return ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
}
export function productPayload(draft: ProductDraft, categories: AdminCategory[]) {
  const category = categories.find(item => item.id === draft.category_id);
  if (!category) throw new Error('Chọn danh mục cho sản phẩm.');
  if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(draft.code.trim())) throw new Error('Mã sản phẩm gồm chữ in hoa, số, dấu gạch ngang hoặc gạch dưới; tối đa 64 ký tự.');
  if (draft.name.trim().length < 2 || draft.name.trim().length > 200) throw new Error('Tên sản phẩm từ 2 đến 200 ký tự.');
  const price = (value: string) => /^[0-9]+$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647;
  if (!price(draft.base_price.trim())) throw new Error('Giá gốc phải là số nguyên VND dương.');
  const sale = draft.sale_price.trim();
  if (sale && (!price(sale) || Number(sale) > Number(draft.base_price))) throw new Error('Giá khuyến mãi phải lớn hơn 0 và không vượt giá gốc.');
  if (draft.description.length > 10000 || draft.material.length > 500) throw new Error('Mô tả tối đa 10.000 ký tự, chất liệu tối đa 500 ký tự.');
  if (draft.variants.length > 200 || draft.media.length > 30) throw new Error('Tối đa 200 SKU và 30 ảnh cho một sản phẩm.');
  const skus = new Set<string>(), combinations = new Set<string>(), colors = new Map<string, string>();
  const variants = draft.variants.map(item => {
    const row = { ...item, sku: item.sku.trim().toUpperCase(), color_code: item.color_code.trim().toLowerCase(),
      color_name: item.color_name.trim(), size: item.size.trim().toUpperCase() };
    if (!/^[A-Z0-9][A-Z0-9_-]{0,99}$/.test(row.sku)) throw new Error('Mỗi SKU cần mã gồm chữ in hoa, số, gạch ngang hoặc gạch dưới.');
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(row.color_code) || !row.color_name || row.color_name.length > 80) throw new Error('Điền mã màu và tên màu hợp lệ cho từng SKU.');
    if (!catalogSizes(category).includes(row.size)) throw new Error('Size SKU không phù hợp danh mục đã chọn.');
    const pair = row.color_code + ':' + row.size;
    if (skus.has(row.sku) || combinations.has(pair)) throw new Error('Không trùng mã SKU hoặc cặp màu/size, kể cả SKU đã ngừng kinh doanh.');
    if (colors.has(row.color_code) && colors.get(row.color_code) !== row.color_name) throw new Error('Tên màu phải thống nhất cho cùng mã màu.');
    skus.add(row.sku); combinations.add(pair); colors.set(row.color_code, row.color_name);
    return row;
  });
  const media = draft.media.map((item, index) => {
    if (item.color_code && !colors.has(item.color_code)) throw new Error('Màu của ảnh phải thuộc một SKU của sản phẩm.');
    if ((!item.product_id || item.source_url) && (!item.source_url?.trim() || !item.license?.trim())) throw new Error('Ảnh mới cần nguồn và quyền sử dụng.');
    return { ...item, source_url: item.source_url?.trim() || null, license: item.license?.trim() || null, sort_order: index + 1 };
  });
  return { product: { id: draft.id, code: draft.code.trim(), name: draft.name.trim(), description: draft.description.trim(),
    material: draft.material.trim(), fit: draft.fit, category_id: draft.category_id, base_price: Number(draft.base_price),
    sale_price: sale ? Number(sale) : null, is_active: draft.is_active }, variants, media };
}

/** Only raster images supported by the public product-images bucket; ignore user filenames. */
export async function validateCatalogImage(file: Pick<File, 'size' | 'type' | 'arrayBuffer'>): Promise<'jpg' | 'png' | 'webp'> {
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error('Ảnh phải có dung lượng lớn hơn 0 và không quá 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const text = (from: number, count: number) => String.fromCharCode(...bytes.slice(from, from + count));
  const webp = text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP';
  if (file.type === 'image/png' && png) return 'png';
  if (file.type === 'image/jpeg' && jpeg) return 'jpg';
  if (file.type === 'image/webp' && webp) return 'webp';
  throw new Error('Chọn ảnh JPEG, PNG hoặc WebP hợp lệ.');
}
