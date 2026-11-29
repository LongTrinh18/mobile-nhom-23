/**
 * Which photo to show for a colour. Photos live in product_media with a color_code
 * (products/{code}/{color_code}/{n}.webp); variants carry the same color_code.
 * Fallback order: photos of that colour → photos shared by all colours → the product cover.
 */
import type { Product } from '../types/shop';

type ImageSource = Pick<Product, 'imageUrl' | 'images' | 'variants'>;

/** color_code values used by the variants with this colour name ("Đen" → ["black"]). */
export function colorCodesFor(product: Pick<Product, 'variants'>, colorName: string): string[] {
  return [...new Set(product.variants.filter(v => v.color === colorName && v.colorCode).map(v => v.colorCode as string))];
}

/** Every photo URL for a colour, in display order. */
export function imagesForColorCode(product: ImageSource, colorCode: string | null | undefined): string[] {
  const all = product.images ?? [];
  const own = colorCode ? all.filter(image => image.colorCode === colorCode) : [];
  if (own.length) return own.map(image => image.url);
  const shared = all.filter(image => image.colorCode === null);
  if (shared.length) return shared.map(image => image.url);
  return product.imageUrl ? [product.imageUrl] : [];
}

export function imagesForColor(product: ImageSource, colorName: string | null | undefined): string[] {
  if (!colorName) return imagesForColorCode(product, null);
  for (const code of colorCodesFor(product, colorName)) {
    const own = (product.images ?? []).filter(image => image.colorCode === code);
    if (own.length) return own.map(image => image.url);
  }
  return imagesForColorCode(product, null);
}

/** Main photo for a colour (undefined → ProductPicture shows the category illustration). */
export const imageForColor = (product: ImageSource, colorName: string | null | undefined): string | undefined =>
  imagesForColor(product, colorName)[0];

export const imageForColorCode = (product: ImageSource, colorCode: string | null | undefined): string | undefined =>
  imagesForColorCode(product, colorCode)[0];

/** Colours in variant order, without repeats. */
export const productColors = (product: Pick<Product, 'variants'>) => [...new Set(product.variants.map(v => v.color))];
