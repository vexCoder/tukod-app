import {describe, expect, it} from 'vite-plus/test';
import {type MarkNode, remarkCallouts} from './callouts';

const text = (value: string): MarkNode => ({type: 'text', value});
const p = (...children: MarkNode[]): MarkNode => ({
  type: 'paragraph',
  children,
});
const quote = (...children: MarkNode[]): MarkNode => ({
  type: 'blockquote',
  children,
});

/** What the plugin makes of a document that holds these. */
const marked = (...children: MarkNode[]) => {
  const root = {type: 'root', children};
  remarkCallouts()(root);
  return root.children;
};

describe('remarkCallouts', () => {
  it('names a quote by the mark it starts with, and takes the mark off', () => {
    expect(marked(quote(p(text('[!WARNING]\nBack it up.')), p(text('Now.')))))
      // The quote's words, without the mark.
      .toEqual([
        {
          ...quote(p(text('Back it up.')), p(text('Now.'))),
          data: {hProperties: {dataCallout: 'warning'}},
        },
      ]);
  });

  it('drops the paragraph that only held the mark', () => {
    expect(marked(quote(p(text('[!tip]')), p(text('Use pnpm.'))))).toEqual([
      {
        ...quote(p(text('Use pnpm.'))),
        data: {hProperties: {dataCallout: 'tip'}},
      },
    ]);
  });

  it('keeps what follows the mark in its own style', () => {
    const bold: MarkNode = {type: 'strong', children: [text('Add it')]};

    expect(marked(quote(p(text('[!NOTE]\n'), bold)))).toEqual([
      {...quote(p(bold)), data: {hProperties: {dataCallout: 'note'}}},
    ]);
  });

  it('finds one inside something else, like a list', () => {
    const [list] = marked({
      type: 'list',
      children: [{type: 'listItem', children: [quote(p(text('[!NOTE]\nx')))]}],
    });

    expect(list!.children![0]!.children![0]!.data).toEqual({
      hProperties: {dataCallout: 'note'},
    });
  });

  it('leaves an ordinary quote, an unknown mark, and a mark not at the start', () => {
    const quotes = [
      quote(p(text('Said once.'))),
      quote(p(text('[!LATER]\nx'))),
      quote(p(text('See [!NOTE]'))),
      p(text('[!NOTE]\nx')),
      quote(),
    ];

    expect(marked(...structuredClone(quotes))).toEqual(quotes);
  });
});
