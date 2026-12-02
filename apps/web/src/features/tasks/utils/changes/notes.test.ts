import {describe, expect, it} from 'vite-plus/test';
import {inDiffOrder, type ReviewNote, reviewComment} from './notes';

function note(
  id: string,
  path: string,
  line: number,
  more: Partial<ReviewNote> = {},
): ReviewNote {
  return {
    id,
    number: 1,
    path,
    side: 'new',
    line,
    code: `line ${line}`,
    text: `note ${id}`,
    ...more,
  };
}

const PATHS = ['src/google-client.ts', 'src/index.ts'];

describe('inDiffOrder', () => {
  it('orders notes by their file’s place in the diff, then by line', () => {
    const notes = [
      note('a', 'src/index.ts', 12),
      note('b', 'src/google-client.ts', 86),
      note('c', 'src/google-client.ts', 9),
      note('d', 'README.md', 1),
    ];

    expect(inDiffOrder(notes, PATHS).map(n => n.id)).toEqual([
      'c',
      'b',
      'a',
      'd',
    ]);
  });

  it('puts a removed line’s note before an added one’s at the same number', () => {
    const notes = [
      note('added', 'src/index.ts', 4),
      note('removed', 'src/index.ts', 4, {side: 'old'}),
    ];

    expect(inDiffOrder(notes, PATHS).map(n => n.id)).toEqual([
      'removed',
      'added',
    ]);
  });
});

describe('reviewComment', () => {
  it('quotes each note’s file and line, then says what was written, in the diff’s order', () => {
    const comment = reviewComment(
      1,
      [
        note('a', 'src/index.ts', 12, {
          side: 'old',
          code: "export {old} from './old';",
          text: 'Why did this go?',
        }),
        note('b', 'src/google-client.ts', 86, {
          code: "      grant_type: 'refresh_token',",
          text: '  Take the grant type from the config.  ',
        }),
      ],
      PATHS,
    );

    expect(comment).toBe(
      [
        "2 review notes on W1's changes.",
        '',
        'src/google-client.ts, line 86:',
        ">       grant_type: 'refresh_token',",
        '',
        'Take the grant type from the config.',
        '',
        'src/index.ts, line 12 (removed):',
        "> export {old} from './old';",
        '',
        'Why did this go?',
      ].join('\n'),
    );
  });

  it('says a single note is one', () => {
    expect(
      reviewComment(
        3,
        [note('a', 'src/index.ts', 2, {code: 'x', text: 'Rename it.'})],
        PATHS,
      ),
    ).toBe(
      [
        "A review note on W3's changes.",
        '',
        'src/index.ts, line 2:',
        '> x',
        '',
        'Rename it.',
      ].join('\n'),
    );
  });
});
