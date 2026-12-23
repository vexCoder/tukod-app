import {markdownText, type SearchBarProps} from '@tukod/ui';
import {type RefObject, useEffect, useRef, useState} from 'react';
import {addSearchArea} from '@/utils/search/areas';
import {mark, partIn, rangesIn, show} from '@/utils/search/drawn';
import {type Match, matchesOf, type SearchPart} from '@/utils/search/matches';

/** Markdown's words, each text read once. */
function reader(): (markdown: string) => string {
  const read = new Map<string, string>();
  return markdown => {
    const known = read.get(markdown);
    if (known !== undefined) return known;
    const words = markdownText(markdown);
    read.set(markdown, words);
    return words;
  };
}

const NONE: ReadonlySet<string> = new Set();

export interface SearchOptions {
  /** What is searched: a press or key in there makes Ctrl+F this search's. */
  area: () => Element | null;
  /** What the parts are drawn in. */
  drawn: RefObject<HTMLElement | null>;
  /** Everything there is to find, in the order it is drawn in. */
  partsOf: (words: (markdown: string) => string) => SearchPart[];
  /** Where it starts: at the newest. */
  newest: 'first' | 'last';
  /** Ctrl+F opens it when nothing on the page was used yet. */
  first?: boolean;
  /** It is about to open. */
  onOpen?: () => void;
}

export interface OpenSearch {
  /** What its SearchBar shows and does, but its label. */
  bar: Omit<SearchBarProps, 'label'>;
}

/**
 * A search over what was said and done, opened with Ctrl+F. It looks in the
 * data, so what no one opened is found too; the parts the match it is on is
 * in are `held` open meanwhile.
 */
export function useSearch({
  area,
  drawn,
  partsOf,
  newest,
  first = false,
  onOpen,
}: SearchOptions): {open: OpenSearch | null; held: ReadonlySet<string>} {
  const [isOpen, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [on, setOn] = useState<Pick<Match, 'part' | 'nth'> | null>(null);
  const [read] = useState(reader);
  const input = useRef<HTMLInputElement>(null);
  const before = useRef<Element | null>(null);

  const matches = isOpen ? matchesOf(partsOf(read), words) : [];
  const start = newest === 'first' ? 0 : matches.length - 1;
  const found = matches.findIndex(m => m.part === on?.part && m.nth === on.nth);
  const at = found >= 0 ? found : start;
  const match = matches[at];
  const part = match?.part;
  const nth = match?.nth;

  // It stays on the match it started at as more comes.
  if (match && found < 0) setOn({part: match.part, nth: match.nth});

  const openIt = () => {
    if (!isOpen) {
      before.current = document.activeElement;
      onOpen?.();
      setOpen(true);
    }
    input.current?.focus({preventScroll: true});
    input.current?.select();
  };
  const latest = useRef({area, openIt});
  useEffect(() => {
    latest.current = {area, openIt};
  });
  useEffect(
    () =>
      addSearchArea({
        root: () => latest.current.area(),
        first,
        open: () => latest.current.openIt(),
      }),
    [first],
  );
  useEffect(() => {
    if (!isOpen) return;
    input.current?.focus({preventScroll: true});
    input.current?.select();
  }, [isOpen]);

  // Marks what is drawn of them, again as that changes.
  const parts = [...new Set(matches.map(m => m.part))].join('\n');
  useEffect(() => {
    const root = drawn.current;
    if (!root || parts === '') return undefined;
    let clear = () => {};
    const draw = () => {
      clear();
      let current: Range | null = null;
      const ranges = parts.split('\n').flatMap(id => {
        const element = partIn(root, id);
        if (!element) return [];
        const here = rangesIn(element, words);
        if (id === part) current = here[nth ?? 0] ?? null;
        return here;
      });
      clear = mark(ranges, current);
    };
    draw();
    const changes = new MutationObserver(draw);
    changes.observe(root, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => {
      changes.disconnect();
      clear();
    };
  }, [drawn, parts, words, part, nth]);

  // Brings the one it is on into view, once what holds it is open.
  useEffect(() => {
    if (part === undefined || nth === undefined) return undefined;
    let left = false;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const bring = () => {
      const element = drawn.current && partIn(drawn.current, part);
      const range = element && rangesIn(element, words)[nth];
      if (range) show(range);
      return Boolean(range);
    };
    void (async () => {
      // A fold draws what it holds a moment after it opens.
      for (let tries = 0; tries < 30 && !left && !bring(); tries += 1) {
        await frame();
      }
      // It moves while folds open and close around it.
      await frame();
      const moving = document
        .getAnimations()
        .filter(a => a instanceof CSSTransition);
      await Promise.allSettled(moving.map(a => a.finished));
      if (!left) bring();
    })();
    return () => {
      left = true;
    };
  }, [drawn, part, nth, words]);

  const go = (by: number) => {
    if (matches.length === 0) return;
    const next = matches[(at + by + matches.length) % matches.length]!;
    setOn({part: next.part, nth: next.nth});
  };
  return {
    open: isOpen
      ? {
          bar: {
            words,
            onWordsChange: value => {
              setWords(value);
              setOn(null);
            },
            at: match ? at + 1 : 0,
            of: matches.length,
            onNext: () => go(1),
            onBack: () => go(-1),
            onClose: () => {
              setOpen(false);
              setOn(null);
              if (before.current instanceof HTMLElement) {
                before.current.focus({preventScroll: true});
              }
            },
            inputRef: input,
          },
        }
      : null,
    held: match ? new Set(match.inside) : NONE,
  };
}
