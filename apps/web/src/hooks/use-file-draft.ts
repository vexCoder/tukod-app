import type {ShownFile} from '@tukod/ui';
import {useState} from 'react';
import {useDropSentFile, useKeepSentFile} from '@/api/sent-files';
import {
  goesAsPicture,
  MOST_PICTURES,
  type Picture,
  readPicture,
  sourceOf,
} from '@/utils/pictures/pictures';
import {
  base64Of,
  kindOf,
  MOST_FILE_BYTES,
  type SentFile,
  sizeOf,
} from '@/utils/sent-files/sent-files';

/** What a file is sent as: a picture whole, or where its copy is. */
type Ready = {picture: Picture} | {file: SentFile};

/** A file waiting to be sent, with what its tile says. */
interface Waiting {
  shown: ShownFile;
  isPicture: boolean;
  /** Settles once it can be sent; `null` for one that can't be read. */
  ready: Promise<Ready | null>;
}

let count = 0;

/**
 * The files waiting to go with the next message or comment of each chat or
 * task, `ownerId`: pasted in, dropped or picked. The agent is shown the first
 * few pictures; any other file, a copy of which is kept, it reads itself. One
 * too big, or that can't be read, is refused through `onRefused`, saying why.
 */
export function useFileDraft(
  ownerId: string,
  onRefused: (message: string) => void,
) {
  const keep = useKeepSentFile();
  const drop = useDropSentFile();
  const [waiting, setWaiting] = useState<Record<string, Waiting[]>>({});
  const here = waiting[ownerId] ?? [];
  const set = (next: (old: Waiting[]) => Waiting[]) =>
    setWaiting(all => ({...all, [ownerId]: next(all[ownerId] ?? [])}));
  const change = (id: string, shown: Partial<ShownFile>) =>
    set(old =>
      old.map(w =>
        w.shown.id === id ? {...w, shown: {...w.shown, ...shown}} : w,
      ),
    );
  const takeOff = (id: string) =>
    set(old => old.filter(w => w.shown.id !== id));

  /** Reads one, and keeps a copy of it unless it goes as a picture. */
  async function prepare(
    file: File,
    id: string,
    isPicture: boolean,
  ): Promise<Ready | null> {
    let picture: Picture | null = null;
    let data = '';
    try {
      if (isPicture) picture = await readPicture(file);
      else data = await base64Of(file);
    } catch {
      takeOff(id);
      onRefused(
        `${file.name} can’t be read. If it’s a folder, add the files in it instead.`,
      );
      return null;
    }
    if (picture !== null) {
      change(id, {preview: sourceOf(picture)});
      return {picture};
    }
    try {
      return {file: await keep.mutateAsync({ownerId, name: file.name, data})};
    } catch (error) {
      takeOff(id);
      onRefused(error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  return {
    /** What the composer shows of them. */
    files: here.map(w => w.shown),
    add: (files: File[]): void => {
      let pictures = here.filter(w => w.isPicture).length;
      const added: Waiting[] = [];
      for (const file of files) {
        if (file.size > MOST_FILE_BYTES) {
          onRefused(
            `${file.name} is ${sizeOf(file.size)}. A file can be up to ${sizeOf(MOST_FILE_BYTES)}.`,
          );
          continue;
        }
        const isPicture = goesAsPicture(file) && pictures < MOST_PICTURES;
        if (isPicture) pictures += 1;
        count += 1;
        const id = `file-${count}`;
        const kind = kindOf(file.name);
        added.push({
          shown: {
            id,
            name: file.name,
            size: sizeOf(file.size),
            ...(kind !== undefined && {kind}),
          },
          isPicture,
          ready: prepare(file, id, isPicture),
        });
      }
      if (added.length > 0) set(old => [...old, ...added]);
    },
    /** Takes one off. Its copy goes too. */
    remove: (id: string): void => {
      const off = here.find(w => w.shown.id === id);
      takeOff(id);
      void off?.ready.then(ready => {
        if (ready !== null && 'file' in ready) {
          drop.mutate({ownerId, path: ready.file.path});
        }
      });
    },
    /** What to send, once all of them can be. */
    ready: async (): Promise<{images: Picture[]; files: SentFile[]}> => {
      const all = await Promise.all(here.map(w => w.ready));
      return {
        images: all.flatMap(r => (r && 'picture' in r ? [r.picture] : [])),
        files: all.flatMap(r => (r && 'file' in r ? [r.file] : [])),
      };
    },
    /** Empties it: they are sent. */
    clear: (): void => {
      set(() => []);
    },
  };
}
