import {
  Command,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from '@ui-sdk/react/command';
import {
  Dialog as Base,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import {CornerDownLeft, Search} from 'lucide-react';
import {type ReactNode, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {nearFound, piecesOf} from '../../utils/found';
import {Icon} from '../base/Icon';
import {SCRIM} from './Dialog';

/** Something to go to, or to do. */
export interface PaletteRow {
  id: string;
  /** What it is at a glance, like an icon or a column's colour. */
  mark: ReactNode;
  /** Its number, like `TUK-12` or `Q3`. */
  number?: string;
  /** What it is called, or says. */
  text: string;
  /** The words around what was found, when its text doesn't have it. */
  passage?: string;
  /** What was typed, as it takes it: `New task “sign”`. */
  typed?: string;
  /** Where it is, faint, like the task a question is in. */
  where?: string;
  /** What kind of thing it is, like Question. */
  kind?: string;
}

export interface PaletteSection {
  id: string;
  title: string;
  rows: readonly PaletteRow[];
  /** How many more there are, which its last row shows. */
  more?: number;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What is typed. */
  words: string;
  onWordsChange: (words: string) => void;
  /** Those with nothing in them are left out. */
  sections: readonly PaletteSection[];
  /**
   * A row was picked, with Enter or a press: called once the palette has
   * closed, so what it opens can take the focus.
   */
  onPick: (id: string) => void;
  /** The rest of a section is asked for. */
  onMore: (sectionId: string) => void;
}

const moreOf = (sectionId: string) => `more ${sectionId}`;

const ROW =
  'group flex h-32 shrink-0 cursor-default items-center px-16 text-body text-fg-soft outline-none data-highlighted:bg-hover data-highlighted:text-fg';

/**
 * Over any page: a field to find anything or do anything, and what it finds
 * by section. The arrow keys go over the rows and Enter picks the lit one.
 */
export function CommandPalette({
  open,
  onOpenChange,
  words,
  onWordsChange,
  sections,
  onPick,
  onMore,
}: CommandPaletteProps) {
  const [lit, setLit] = useState<string | null>(null);
  const picked = useRef<string | null>(null);
  const shown = sections.filter(({rows}) => rows.length > 0);
  const ids = shown.flatMap(({id, rows, more}) => [
    ...rows.map(row => row.id),
    ...(more ? [moreOf(id)] : []),
  ]);
  // The first row is lit until the person goes to another that is there.
  const current = lit !== null && ids.includes(lit) ? lit : (ids[0] ?? null);

  return (
    <Base
      open={open}
      onOpenChange={next => onOpenChange(next)}
      onOpenChangeComplete={now => {
        const id = picked.current;
        picked.current = null;
        if (now) return;
        setLit(null);
        if (id !== null) onPick(id);
      }}
    >
      <DialogBackdrop
        className={cn(SCRIM, 'duration-120 data-ending-style:duration-0')}
      />
      <DialogContent
        initialFocus="input"
        className="fixed top-72 left-1/2 flex max-h-[calc(100vh-144px)] w-680 max-w-[calc(100vw-64px)] -translate-x-1/2 flex-col border border-edge bg-raised shadow-dialog outline-none transition-opacity duration-120 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-0"
      >
        <DialogTitle className="sr-only">Search or do anything</DialogTitle>
        <Command
          filter={false}
          loop
          value={current}
          onValueChange={next => {
            // Nothing lit is the first again.
            if (typeof next === 'string') setLit(next);
          }}
          query={words}
          onQueryChange={typed => {
            setLit(null);
            onWordsChange(typed);
          }}
          onAction={id => {
            const section = shown.find(s => moreOf(s.id) === id);
            if (section) {
              onMore(section.id);
              return;
            }
            picked.current = id;
            onOpenChange(false);
          }}
          className="flex min-h-0 flex-col"
        >
          <div className="flex h-48 shrink-0 items-center gap-12 border-b border-line px-16">
            <Icon icon={Search} size={16} className="text-muted" />
            <CommandInput
              aria-label="Search or do anything"
              placeholder="Search or do anything"
              onKeyDown={event => {
                // Esc closes, whatever was typed.
                if (event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                onOpenChange(false);
              }}
              className="min-w-0 flex-1 bg-transparent text-message text-fg outline-none placeholder:text-faint"
            />
          </div>
          <CommandList className="flex min-h-0 flex-col overflow-y-auto pb-8 empty:hidden">
            {shown.map(({id, title, rows, more}) => (
              <CommandGroup key={id} className="flex shrink-0 flex-col">
                <CommandGroupLabel className="px-16 pt-10 pb-4 text-caption text-faint">
                  {title}
                </CommandGroupLabel>
                {rows.map(row => (
                  <Row key={row.id} row={row} words={words} />
                ))}
                {more ? (
                  <CommandItem
                    value={moreOf(id)}
                    label={`${more} more in ${title}`}
                    aria-label={`${more} more in ${title}`}
                    className={cn(ROW, 'pl-92 text-small text-muted')}
                  >
                    {more} more
                  </CommandItem>
                ) : null}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Base>
  );
}

function Row({row, words}: {row: PaletteRow; words: string}) {
  const {id, mark, number, text, passage, typed, where, kind} = row;
  const said = typed === undefined ? text : `${text} “${typed}”`;
  return (
    <CommandItem
      value={id}
      label={said}
      aria-label={[number, said, passage, where, kind]
        .filter(Boolean)
        .join(', ')}
      className={ROW}
    >
      <span className="flex w-24 shrink-0 items-center text-muted">{mark}</span>
      <span className="w-52 shrink-0 font-mono text-small text-faint">
        {number}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {typed === undefined ? (
          <Found text={text} words={words} />
        ) : (
          <>
            {text} <span className="text-fg">“{typed}”</span>
          </>
        )}
        {passage && (
          <span className={cn(text !== '' && 'pl-8 text-faint')}>
            <Found
              text={nearFound(passage, words, text === '' ? 24 : 12)}
              words={words}
            />
          </span>
        )}
      </span>
      {where && (
        <span className="max-w-200 shrink-0 truncate pl-20 text-small text-faint">
          {where}
        </span>
      )}
      <span className="ml-20 w-76 shrink-0 text-small text-muted">{kind}</span>
      <span className="flex w-16 shrink-0 justify-end">
        <Icon
          icon={CornerDownLeft}
          size={12}
          className="hidden text-muted group-data-highlighted:block"
        />
      </span>
    </CommandItem>
  );
}

/** A text with what the words found in it marked. */
function Found({text, words}: {text: string; words: string}) {
  let at = 0;
  return piecesOf(text, words).map(piece => {
    const key = at;
    at += piece.text.length;
    return piece.found ? (
      <mark
        key={key}
        className="bg-transparent font-semibold text-fg shadow-[inset_0_-1px_0_var(--color-muted)]"
      >
        {piece.text}
      </mark>
    ) : (
      piece.text
    );
  });
}
