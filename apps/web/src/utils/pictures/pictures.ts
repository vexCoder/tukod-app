import {base64Of} from '../sent-files/sent-files';

/** The kinds of picture agents take. */
const KINDS = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

export type PictureKind = (typeof KINDS)[number];

/** A picture sent to an agent: its type, like `image/png`, and its bytes in base64. */
export interface Picture {
  mimeType: PictureKind;
  data: string;
  /** Its file's name. Older ones went without. */
  name?: string;
}

const isKind = (type: unknown): type is PictureKind =>
  KINDS.includes(type as PictureKind);

/** The biggest picture an agent is shown: 10 MB. */
export const MOST_BYTES = 10 * 1024 * 1024;

/** The most pictures an agent is shown with one message or comment. */
export const MOST_PICTURES = 8;

/** Whether an agent can be shown it. Any other goes as a file. */
export const goesAsPicture = (file: File): boolean =>
  isKind(file.type) && file.size <= MOST_BYTES;

/** Reads a picture an agent can be shown. */
export async function readPicture(file: File): Promise<Picture> {
  return {
    mimeType: file.type as PictureKind,
    data: await base64Of(file),
    // A long one is cut, as only its start is ever shown.
    ...(file.name !== '' && {name: file.name.slice(0, 255)}),
  };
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
