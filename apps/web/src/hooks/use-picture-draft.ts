import type {ComposerFile} from '@tukod/ui';
import {useState} from 'react';
import {
  type Picture,
  PictureRefusedError,
  readPicture,
  sizeOf,
  sourceOf,
} from '@/utils/pictures/pictures';

/** The most pictures that go with one message or comment. */
export const MOST_PICTURES = 8;

/** A picture waiting to be sent, with what its chip says. */
interface Waiting {
  id: string;
  name: string;
  bytes: number;
  picture: Picture;
}

let count = 0;

/**
 * The pictures waiting to go with the next message or comment, for each
 * `key`, like a chat's id: pasted in, dropped or picked. A file that can't
 * go is refused through `onRefused`, saying why.
 */
export function usePictureDraft(
  key: string,
  onRefused: (message: string) => void,
) {
  const [waiting, setWaiting] = useState<Record<string, Waiting[]>>({});
  const here = waiting[key] ?? [];
  const set = (next: (old: Waiting[]) => Waiting[]) =>
    setWaiting(all => ({...all, [key]: next(all[key] ?? [])}));

  return {
    /** The pictures to send. */
    pictures: here.map(w => w.picture),
    /** What the composer shows of them. */
    files: here.map((w): ComposerFile => ({
      id: w.id,
      name: w.name,
      size: sizeOf(w.bytes),
      kind: w.picture.mimeType.replace('image/', ''),
      preview: sourceOf(w.picture),
    })),
    add: async (files: File[]): Promise<void> => {
      let room = MOST_PICTURES - here.length;
      for (const file of files) {
        if (room <= 0) {
          onRefused(`Up to ${MOST_PICTURES} pictures go with one message.`);
          return;
        }
        try {
          const picture = await readPicture(file);
          count += 1;
          const id = `picture-${count}`;
          room -= 1;
          set(old => [
            ...old,
            {id, name: file.name, bytes: file.size, picture},
          ]);
        } catch (error) {
          if (!(error instanceof PictureRefusedError)) throw error;
          onRefused(error.message);
        }
      }
    },
    remove: (id: string): void => {
      set(old => old.filter(w => w.id !== id));
    },
    clear: (): void => {
      set(() => []);
    },
  };
}
