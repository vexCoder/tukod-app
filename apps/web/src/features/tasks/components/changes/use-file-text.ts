// A changed file's whole text on each side of the task's diff, through the
// query cache: what its lines are coloured by, and where the lines around a
// change come from. A blob never changes, so each is read once.
import {useQuery} from '@tanstack/react-query';
import type {DiffFileText} from '@tukod/ui';
import {useState} from 'react';
import {useTRPC} from '@/lib/trpc';
import type {OwnedFile} from '../../utils/changes/views';

/** With the line ends the diff's own lines have. */
const plainEnds = (text: string) => text.replaceAll('\r\n', '\n');

/**
 * The file with its text, once `wanted`. When the file changes, the one
 * before stays with its own text until the new one's has come, so its colours
 * and the lines shown around its changes don't come and go.
 */
export function useFileText(
  taskId: string,
  file: OwnedFile,
  wanted: boolean,
): {file: OwnedFile; text: DiffFileText} {
  const trpc = useTRPC();
  const read = (blob: string | null) =>
    trpc.tasks.fileText.queryOptions(
      {id: taskId, blob: blob ?? ''},
      {
        enabled: wanted && blob !== null,
        staleTime: Infinity,
        select: plainEnds,
      },
    );
  const before = useQuery(read(file.blobs.before));
  const after = useQuery(read(file.blobs.after));
  const now = {
    file,
    text: {before: before.data ?? null, after: after.data ?? null},
  };
  const [kept, setKept] = useState(now);
  if (before.isLoading || after.isLoading) return kept;
  if (
    kept.file !== file ||
    kept.text.before !== now.text.before ||
    kept.text.after !== now.text.after
  ) {
    setKept(now);
  }
  return now;
}
