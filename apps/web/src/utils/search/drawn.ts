// What a search found, on the page: where the words are in what is drawn,
// marked without changing it, and brought into view.
import {placesOf} from './matches';

/** What isn't what was said: a code block's head, and times. */
const ASIDE = 'figcaption, time';

/** The text drawn in a part, with each piece's node, and a new line where a block starts or ends. */
function textIn(part: Element): {
  text: string;
  nodes: Array<{node: Text; at: number}>;
} {
  const nodes: Array<{node: Text; at: number}> = [];
  let text = '';
  const visit = (element: Element) => {
    for (const child of element.childNodes) {
      if (child instanceof Text) {
        nodes.push({node: child, at: text.length});
        text += child.data;
      } else if (child instanceof Element) {
        // A part in it is looked in on its own.
        if (child.matches(ASIDE) || child.hasAttribute('data-part')) continue;
        const own =
          child.tagName === 'BR' ||
          !getComputedStyle(child).display.startsWith('inline');
        if (own) text += '\n';
        visit(child);
        if (own) text += '\n';
      }
    }
  };
  visit(part);
  return {text, nodes};
}

/** Where the words are in a part that is drawn, in order. */
export function rangesIn(part: Element, words: string): Range[] {
  const {text, nodes} = textIn(part);
  const {length} = words.trim();
  const point = (at: number) => nodes.findLast(n => n.at <= at) ?? nodes[0]!;
  return placesOf(text, words).map(start => {
    const range = document.createRange();
    const first = point(start);
    const last = point(start + length - 1);
    range.setStart(first.node, start - first.at);
    range.setEnd(last.node, start + length - last.at);
    return range;
  });
}

/** The part of that id, if it is drawn. */
export const partIn = (root: Element, id: string) =>
  root.querySelector(`[data-part="${CSS.escape(id)}"]`);

/** The page's highlight of that name, which every search on it adds to. */
function highlight(name: string): Highlight {
  const known = CSS.highlights.get(name);
  if (known) return known;
  const made = new Highlight();
  CSS.highlights.set(name, made);
  return made;
}

/** Marks what was found, and the one the search is on; it gives what takes that away. */
export function mark(found: readonly Range[], on: Range | null): () => void {
  const all = highlight('search');
  const current = highlight('search-current');
  // The one it is on reads over the rest.
  current.priority = 1;
  for (const range of found) all.add(range);
  if (on) current.add(on);
  return () => {
    for (const range of found) all.delete(range);
    if (on) current.delete(on);
  };
}

/** How near an edge still counts as out of view: under the search itself. */
const EDGE = 72;

/** Scrolls whatever it is in so it can be seen, in the middle when it wasn't. */
export function show(range: Range): void {
  let box = range.startContainer.parentElement;
  for (; box; box = box.parentElement) {
    const {overflowX, overflowY} = getComputedStyle(box);
    const at = range.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (/auto|scroll/.test(overflowY) && box.scrollHeight > box.clientHeight) {
      const edge = Math.min(EDGE, box.clientHeight / 4);
      if (at.top < view.top + edge || at.bottom > view.bottom - edge) {
        box.scrollTop += at.top - view.top - box.clientHeight / 2;
      }
    }
    if (/auto|scroll/.test(overflowX) && box.scrollWidth > box.clientWidth) {
      if (at.left < view.left || at.right > view.right) {
        box.scrollLeft += at.left - view.left - box.clientWidth / 2;
      }
    }
  }
}
