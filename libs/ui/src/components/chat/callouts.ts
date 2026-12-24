// Callouts, GitHub's own way: a quote that starts with a mark on its own,
// like `> [!WARNING]`.
import type {CalloutKind} from './Callout';

/** The marks GitHub knows, and what each is drawn as. */
const MARKS: Readonly<Record<string, CalloutKind>> = {
  WARNING: 'warning',
  CAUTION: 'warning',
  NOTE: 'note',
  IMPORTANT: 'note',
  TIP: 'tip',
};

/** A mark at the start of a quote, and the space after it. */
const MARK = /^\[!([a-z]+)\]\s*/i;

/** A part of a parsed Markdown document, as far as this looks at it. */
export interface MarkNode {
  type: string;
  value?: string;
  children?: MarkNode[];
  data?: {hName?: string; hProperties?: Record<string, string>};
}

/** Names the quote by its mark, and takes the mark off, if it starts with one. */
function readMark(quote: MarkNode): void {
  const first = quote.children?.[0];
  const words = first?.type === 'paragraph' ? first.children?.[0] : undefined;
  if (words?.type !== 'text' || words.value === undefined) return;
  const mark = MARK.exec(words.value);
  const kind = mark && MARKS[mark[1]!.toUpperCase()];
  if (!kind) return;
  words.value = words.value.slice(mark[0].length);
  if (words.value === '') first!.children!.shift();
  if (first!.children!.length === 0) quote.children!.shift();
  quote.data = {hProperties: {dataCallout: kind}};
}

/** A remark plugin that finds callouts: each one's quote says which it is. */
export function remarkCallouts(): (tree: MarkNode) => void {
  return function visit(node) {
    if (node.type === 'blockquote') readMark(node);
    node.children?.forEach(visit);
  };
}
