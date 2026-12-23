import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  anchorOf,
  type DiffLineData,
  type DiffNoteData,
  type NoteAnchor,
} from './types';

/** The two lines a pick is between, either of them first. */
interface Pick {
  from: NoteAnchor;
  to: NoteAnchor;
}

/** Lines by their place among the file's lines on screen, both ends included. */
export interface Places {
  from: number;
  to: number;
}

export interface Noting {
  /** Goes on what holds the lines, each with its place in `data-place`. */
  box: RefObject<HTMLDivElement | null>;
  /** The lines the note being written is about. */
  adding: Places | null;
  /** What is written of it so far. */
  draft: string;
  setDraft: (text: string) => void;
  /** The saved note being written again, by its id. */
  editing: string | null;
  edit: (id: string) => void;
  /** Closes what is being written, saved or not. */
  close: () => void;
  /** Points at a saved note, whose lines light up, or at none. */
  point: (id: string | null) => void;
  /** The lines that are lit: those being picked, or the open or pointed note's. */
  lit: Places | null;
  /** Where each saved note is, by its id, as far as its last line shows. */
  placeOf: (note: DiffNoteData) => number | null;
  /** The mouse pressed a line, which picks it and those it is dragged over. */
  press: (event: ReactPointerEvent, at: NoteAnchor) => void;
  /** Picks a line, or the lines from the one picked before up to it. */
  pick: (at: NoteAnchor, extend: boolean) => void;
}

const keyOf = ({side, line}: NoteAnchor) => `${side}:${line}`;

/** The place of the line at this height, or of the nearest one above it, or the first. */
function placeAt(box: Element, y: number): number | null {
  const rows = box.querySelectorAll<HTMLElement>('[data-place]');
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (rows[middle]!.getBoundingClientRect().top <= y) low = middle;
    else high = middle - 1;
  }
  const row = rows[low];
  return row ? Number(row.dataset['place']) : null;
}

/**
 * Which of a file's lines a review note is written about: a press on one, a
 * drag over several, or a press and then another with Shift. Esc drops a
 * drag. The lines are kept by their numbers, so they stay the same ones when
 * the diff changes around them.
 */
export function useNoting(
  lines: readonly DiffLineData[],
  notes: readonly DiffNoteData[],
): Noting {
  const box = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState<Pick | {id: string} | null>(null);
  const [drag, setDrag] = useState<(Pick & {extend: boolean}) | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const places = useMemo(
    () =>
      new Map(
        lines.flatMap((line, place) => {
          const at = anchorOf(line);
          return at ? [[keyOf(at), place] as const] : [];
        }),
      ),
    [lines],
  );
  const placesOf = (pick: Pick | null | undefined): Places | null => {
    if (!pick) return null;
    const from = places.get(keyOf(pick.from));
    const to = places.get(keyOf(pick.to));
    if (from === undefined && to === undefined) return null;
    const ends = [from ?? to!, to ?? from!];
    return {from: Math.min(...ends), to: Math.max(...ends)};
  };

  const written = writing !== null && 'from' in writing ? writing : null;
  const dragged = useMemo<Pick | null>(
    () =>
      drag && {
        from: drag.extend && written ? written.from : drag.from,
        to: drag.to,
      },
    [drag, written],
  );

  useEffect(() => {
    if (!dragged) return;
    const move = (event: PointerEvent) => {
      const place = box.current && placeAt(box.current, event.clientY);
      const to = place === null ? null : anchorOf(lines[place]!);
      if (to && keyOf(to) !== keyOf(dragged.to)) {
        setDrag(was => was && {...was, to});
      }
    };
    const drop = () => setDrag(null);
    const release = () => {
      setWriting(dragged);
      drop();
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only the drag: a note open meanwhile stays.
      event.preventDefault();
      event.stopPropagation();
      drop();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', drop);
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', drop);
      window.removeEventListener('keydown', keys, true);
    };
  }, [dragged, lines]);

  const editing = writing !== null && 'id' in writing ? writing.id : null;
  const open = editing ?? pointed;
  return {
    box,
    adding: placesOf(written),
    draft,
    setDraft,
    editing,
    edit: id => setWriting({id}),
    close: () => {
      setWriting(null);
      setDraft('');
      setPointed(null);
    },
    point: setPointed,
    lit: placesOf(
      dragged ?? written ?? (open ? notes.find(n => n.id === open) : null),
    ),
    placeOf: note => places.get(keyOf(note.to)) ?? null,
    press: useCallback((event, at) => {
      if (event.button !== 0) return;
      setDrag({from: at, to: at, extend: event.shiftKey});
    }, []),
    pick: useCallback((at, extend) => {
      setWriting(was => ({
        from: extend && was !== null && 'from' in was ? was.from : at,
        to: at,
      }));
    }, []),
  };
}
