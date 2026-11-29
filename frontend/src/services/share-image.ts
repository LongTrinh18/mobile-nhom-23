/** Web build: browsers share remote files through navigator.share({ files }) instead (see product-share.ts). */
export function imageType(url: string): { ext: string; mimeType: string } {
  const ext = (url.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1] ?? 'jpg').toLowerCase();
  const mimeType = ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/jpeg';
  return { ext, mimeType };
}

export async function downloadShareImage(_url: string, _name: string): Promise<{ uri: string; mimeType: string } | null> {
  return null;
}
