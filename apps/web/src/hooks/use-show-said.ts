import {type RefObject, useEffect, useState} from 'react';
import {type AskedFor, useAsked} from '@/stores/asks';
import {mark, partIn, rangesIn, show} from '@/utils/search/drawn';

/** How long what was said has to be drawn, in ms: its log is read first. */
const WAIT = 5000;

/**
 * Goes to something said, when it is asked for from elsewhere: once it is
 * drawn it is brought into view with the words that found it marked, until
 * the next press or key. `of` is whose it is, a task's or a chat's id;
 * `before` runs first, to have it drawn. `what` is what it is asked for as.
 */
export function useShowSaid(
  of: string,
  drawn: RefObject<HTMLElement | null>,
  before?: (id: string) => void,
  what: Extract<
    AskedFor,
    'show-said' | 'show-part' | 'show-comment'
  > = 'show-said',
): void {
  const [said, setSaid] = useState<{id: string; words: string} | null>(null);
  useAsked(what, of, ({id, text}) => {
    if (id === undefined) return;
    before?.(id);
    setSaid({id, words: text ?? ''});
  });
  useEffect(() => {
    const root = drawn.current;
    if (said === null || root === null) return undefined;
    let clear = () => {};
    let left = false;
    const until = performance.now() + WAIT;
    const bring = () => {
      const part = partIn(root, said.id);
      if (!part) return false;
      const ranges = (said.words.match(/[\p{L}\p{N}]+/gu) ?? []).flatMap(word =>
        rangesIn(part, word),
      );
      const all = document.createRange();
      all.selectNodeContents(part);
      clear();
      clear = mark(ranges, null);
      show(ranges[0] ?? all);
      return true;
    };
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    void (async () => {
      while (!left && !bring() && performance.now() < until) await frame();
      // The page moves while the rest of it is read and laid out.
      await frame();
      if (!left) bring();
    })();
    const done = () => setSaid(null);
    document.addEventListener('pointerdown', done, true);
    document.addEventListener('keydown', done, true);
    return () => {
      left = true;
      clear();
      document.removeEventListener('pointerdown', done, true);
      document.removeEventListener('keydown', done, true);
    };
  }, [said, drawn]);
}
