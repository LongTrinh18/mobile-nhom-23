import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
import { formatVnd, type Product } from '../types/shop';
import { downloadShareImage, imageType } from './share-image';

export type ShareableProduct = Pick<Product, 'id' | 'name' | 'priceVnd'> & {
  /** Photo of the colour on screen; shared as an image when possible */
  imageUrl?: string;
  /** Opens the shared link on the same colour / size */
  variantId?: string;
  /** e.g. "Đen · M" */
  detail?: string;
};
/**
 * shared       → shared with photo + text (iOS, web) or text only
 * shared-image → Android: photo shared, name + link copied to the clipboard to paste next to it
 * copied       → web without share support: link copied
 */
export type ShareOutcome = 'shared' | 'shared-image' | 'copied' | 'dismissed';

export function productShareUrl(product: Pick<ShareableProduct, 'id' | 'variantId'>): string {
  return Linking.createURL('/products/' + encodeURIComponent(product.id), product.variantId ? { queryParams: { variantId: product.variantId } } : undefined);
}

export function productShareText(product: ShareableProduct): string {
  return product.name + (product.detail ? ' (' + product.detail + ')' : '') + '\n' + formatVnd(product.priceVnd);
}

async function shareOnWeb(product: ShareableProduct, text: string, url: string): Promise<ShareOutcome> {
  if (typeof navigator !== 'undefined' && navigator.share) {
    let files: globalThis.File[] | undefined;
    if (product.imageUrl && typeof navigator.canShare === 'function') {
      try {
        const blob = await (await fetch(product.imageUrl)).blob();
        const { ext, mimeType } = imageType(product.imageUrl);
        const file = new globalThis.File([blob], 'san-pham.' + ext, { type: blob.type || mimeType });
        if (navigator.canShare({ files: [file] })) files = [file];
      } catch { /* share without the photo */ }
    }
    try { await navigator.share({ title: product.name, text, url, ...(files ? { files } : {}) }); return 'shared'; }
    catch (error) { if (error instanceof Error && error.name === 'AbortError') return 'dismissed'; throw error; }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text + '\n' + url); return 'copied';
  }
  throw new Error('Trình duyệt chưa hỗ trợ chia sẻ hoặc sao chép liên kết.');
}

export async function shareProduct(product: ShareableProduct): Promise<ShareOutcome> {
  const url = productShareUrl(product);
  const text = productShareText(product);
  if (Platform.OS === 'web') return shareOnWeb(product, text, url);

  const image = product.imageUrl ? await downloadShareImage(product.imageUrl, 'san-pham-' + product.id) : null;
  if (image && Platform.OS === 'ios') {
    // iOS attaches the photo and the text in one share.
    const result = await Share.share({ url: image.uri, message: text + '\n' + url, title: product.name });
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  }
  if (image && Platform.OS === 'android' && await Sharing.isAvailableAsync()) {
    // Android's share sheet takes either a file or text: send the photo, keep the text on the clipboard.
    await Clipboard.setStringAsync(text + '\n' + url);
    await Sharing.shareAsync(image.uri, { mimeType: image.mimeType, dialogTitle: 'Chia sẻ ' + product.name });
    return 'shared-image';
  }
  const result = await Share.share({ title: product.name, message: text + '\n' + url }, { dialogTitle: 'Chia sẻ sản phẩm' });
  return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
}
