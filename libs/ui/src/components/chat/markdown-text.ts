// The words of Markdown as they are drawn, for what looks in them without
// drawing them, like a search.
import ReactMarkdown from 'react-markdown';
import type {MarkNode} from './callouts';
import {PLUGINS} from './markdown-plugins';

/** What holds words that read on from one part to the next. */
const INLINE = new Set([
  'paragraph',
  'heading',
  'tableCell',
  'emphasis',
  'strong',
  'delete',
  'link',
  'linkReference',
]);

function wordsIn(node: MarkNode & {alt?: string | null}): string {
  switch (node.type) {
    case 'break':
      return '\n';
    case 'image':
    case 'imageReference':
      return node.alt || 'Image';
    case 'definition':
      return '';
  }
  if (node.value !== undefined) return node.value;
  return (node.children ?? [])
    .map(wordsIn)
    .join(INLINE.has(node.type) ? '' : '\n');
}

/** Markdown's words with none of its marks, each block on a line of its own. */
export function markdownText(text: string): string {
  let words = '';
  // It only parses: what it would draw is let go.
  ReactMarkdown({
    children: text,
    remarkPlugins: [
      ...PLUGINS,
      () => (tree: MarkNode) => {
        words = wordsIn(tree);
      },
    ],
  });
  return words;
}
