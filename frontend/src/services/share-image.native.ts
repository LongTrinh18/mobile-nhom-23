import { Directory, File, Paths } from 'expo-file-system';

const MIME: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

export function imageType(url: string): { ext: string; mimeType: string } {
  const ext = (url.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1] ?? 'jpg').toLowerCase();
  return { ext, mimeType: MIME[ext] ?? 'image/jpeg' };
}

/**
 * Downloads a product photo into the cache so the share sheet can attach the file itself.
 * Returns null when the photo cannot be downloaded (offline, 404): the caller then shares text only.
 */
export async function downloadShareImage(url: string, name: string): Promise<{ uri: string; mimeType: string } | null> {
  try {
    const { ext, mimeType } = imageType(url);
    const folder = new Directory(Paths.cache, 'share');
    if (!folder.exists) folder.create();
    const target = new File(folder, name.replace(/[^a-z0-9-]/gi, '-') + '.' + ext);
    if (target.exists) target.delete();
    const file = await File.downloadFileAsync(url, target);
    return { uri: file.uri, mimeType };
  } catch {
    return null;
  }
}
