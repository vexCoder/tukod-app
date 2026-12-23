/** The kinds of picture agents take. */
const KINDS = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

export type PictureKind = (typeof KINDS)[number];

/** A picture sent to an agent: its type, like `image/png`, and its bytes in base64. */
export interface Picture {
  mimeType: PictureKind;
  data: string;
}

const isKind = (type: unknown): type is PictureKind =>
  KINDS.includes(type as PictureKind);

/** The biggest picture sent: 10 MB. */
export const MOST_BYTES = 10 * 1024 * 1024;

/** A file that can't be sent as a picture, saying why. */
export class PictureRefusedError extends Error {
  override name = 'PictureRefusedError';
}

/** Reads a file to send as a picture, refusing other kinds and big ones. */
export async function readPicture(file: File): Promise<Picture> {
  const kind = file.type;
  if (!isKind(kind)) {
    throw new PictureRefusedError(
      `${file.name} isn’t a PNG, JPEG, GIF or WebP picture.`,
    );
  }
  if (file.size > MOST_BYTES) {
    throw new PictureRefusedError(`${file.name} is over 10 MB.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  // In pieces, so a big picture doesn't overflow the call's arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return {mimeType: kind, data: btoa(binary)};
}

/** The pictures a prompt or comment event says it carried. */
export function picturesOf(data: Record<string, unknown>): Picture[] {
  const images = data['images'];
  if (!Array.isArray(images)) return [];
  return images.filter(
    (image): image is Picture =>
      typeof image === 'object' &&
      image !== null &&
      isKind((image as Picture).mimeType) &&
      typeof (image as Picture).data === 'string',
  );
}

/** The picture as a `data:` URL, to show it. */
export function sourceOf(picture: {mimeType: string; data: string}): string {
  return `data:${picture.mimeType};base64,${picture.data}`;
}

/** A size in words: `900 B`, `18 KB` or `1.2 MB`. */
export function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
