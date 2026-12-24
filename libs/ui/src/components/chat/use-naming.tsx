import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import MentionDeck, {type Mention, mentionId} from '../../bits/MentionDeck';
import {cn} from '../../utils/cn';
import {matching, mentionAt, saidOf, type Sign, withMention} from './mention';

/** What a sign lists once it is typed. */
export interface Nameables {
  sign: Sign;
  /** What is listed, like `Tasks to tag`. */
  label: string;
  of: readonly Mention[];
}

export interface NamingOptions {
  field: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValueChange: (value: string) => void;
  /** What each sign lists. One with nothing to list is a plain letter. */
  lists: readonly Nameables[];
  /** Where the list goes and how wide it is. */
  deckClassName: string;
}

export interface Naming {
  /** The list, while a name is being typed; `null` otherwise. */
  deck: ReactNode;
  /** What the field says of the list to a screen reader. */
  aria: {
    'aria-autocomplete'?: 'list';
    'aria-controls'?: string;
    'aria-activedescendant'?: string;
  };
  /** Takes the keys the list uses while it is open. Whether this was one. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** What is typed now, which may begin a name. */
  onType: (text: string) => void;
  /** The caret moved in the field. */
  onSelect: () => void;
  onBlur: () => void;
}

/**
 * Naming an agent or a task in a field: its sign lists them over the text,
 * what is typed after narrows it, and Enter, Tab or a click puts the one lit
 * in. Escape closes the list and leaves what is typed.
 */
export function useNaming({
  field,
  value,
  onValueChange,
  lists,
  deckClassName,
}: NamingOptions): Naming {
  const deck = useId();
  /** Where the caret is, while the field has the focus. */
  const [caret, setCaret] = useState<number | null>(null);
  /** The sign whose list was closed, or whose name was picked. */
  const [settled, setSettled] = useState<number | null>(null);
  const [lit, setLit] = useState(0);
  /** Where the caret goes once the picked name is in the field. */
  const next = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (next.current === null) return;
    field.current?.setSelectionRange(next.current, next.current);
    next.current = null;
  }, [field, value]);

  /** The name begun last before the caret, of those that list something. */
  const begunAt = (text: string, at: number | null) =>
    at === null
      ? null
      : (lists
          .filter(list => list.of.length > 0)
          .flatMap(list => {
            const begun = mentionAt(text, at, list.sign);
            return begun ? {...begun, list} : [];
          })
          .toSorted((a, b) => b.from - a.from)[0] ?? null);

  const begun = begunAt(value, caret);
  const named =
    begun === null || begun.from === settled
      ? []
      : matching(begun.list.of, begun.term);
  const active = Math.min(lit, named.length - 1);
  const open = named.length > 0;

  /** Follows the caret as it moves; another sign, or none, lists anew. */
  function follow(text: string, at: number | null): void {
    setCaret(at);
    const now = begunAt(text, at);
    if (now?.from !== begun?.from || now?.term !== begun?.term) setLit(0);
    if (now === null) setSettled(null);
  }

  function pick(mention: Mention): void {
    if (begun === null) return;
    const said = withMention(value, begun, saidOf(mention), begun.list.sign);
    next.current = said.caret;
    setSettled(begun.from);
    setCaret(said.caret);
    onValueChange(said.text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!open || event.nativeEvent.isComposing) return false;
    switch (event.key) {
      case 'ArrowDown':
        setLit((active + 1) % named.length);
        break;
      case 'ArrowUp':
        setLit((active - 1 + named.length) % named.length);
        break;
      case 'Enter':
      case 'Tab':
        if (event.shiftKey) return false;
        pick(named[active]!);
        break;
      case 'Escape':
        // Only the list closes, not what the field is in.
        event.stopPropagation();
        setSettled(begun!.from);
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  }

  return {
    deck: open ? (
      <MentionDeck
        id={deck}
        label={begun!.list.label}
        mentions={named}
        active={active}
        onActive={setLit}
        onPick={pick}
        className={cn(
          deckClassName,
          // A task's title is longer than an agent's name.
          begun!.list.sign === '#' && 'w-380 max-w-full',
        )}
      />
    ) : null,
    aria: {
      ...(lists.some(list => list.of.length > 0) && {
        'aria-autocomplete': 'list',
      }),
      ...(open && {
        'aria-controls': deck,
        'aria-activedescendant': mentionId(deck, active),
      }),
    },
    onKeyDown,
    onType: text => {
      follow(text, field.current?.selectionStart ?? null);
      onValueChange(text);
    },
    onSelect: () => {
      const at = field.current;
      if (at && document.activeElement === at) {
        follow(at.value, at.selectionStart);
      }
    },
    onBlur: () => setCaret(null),
  };
}
