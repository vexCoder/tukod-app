import {describe, expect, it} from 'vite-plus/test';
import {changesOf, inDiffOrder, type ReviewNote, willDo} from './notes';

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

describe('changesOf', () => {
  const task = {paths: PATHS, items: [1, 2, 3]};

  it('asks each work item its own notes, by number, each saying the line it is about, in the diff’s order', () => {
    expect(
      changesOf(
        [
          note('a', 'src/index.ts', 12, {
            number: 2,
            side: 'old',
            code: "export {old} from './old';",
            text: 'Why did this go?',
          }),
          note('b', 'src/index.ts', 4, {code: 'x', text: 'Rename it.'}),
          note('c', 'src/google-client.ts', 86, {
            code: "      grant_type: 'refresh_token',",
            text: '  Take the grant type from the config.  ',
          }),
        ],
        '',
        null,
        task,
      ),
    ).toEqual({
      items: [
        {
          number: 1,
          text: [
            'Take the grant type from the config.',
            '',
            'src/google-client.ts, line 86:',
            ">       grant_type: 'refresh_token',",
            '',
            'Rename it.',
            '',
            'src/index.ts, line 4:',
            '> x',
          ].join('\n'),
        },
        {
          number: 2,
          text: [
            'Why did this go?',
            '',
            'src/index.ts, line 12 (removed):',
            "> export {old} from './old';",
          ].join('\n'),
        },
      ],
    });
  });

  it('asks what was written of the work item picked, before its notes', () => {
    expect(
      changesOf(
        [note('a', 'src/index.ts', 2, {number: 3, code: 'x', text: 'No.'})],
        '  Handle a failed sign-in.  ',
        3,
        task,
      ),
    ).toEqual({
      items: [
        {
          number: 3,
          text: 'Handle a failed sign-in.\n\nNo.\n\nsrc/index.ts, line 2:\n> x',
        },
      ],
    });
  });

  it('asks what was written of the whole task when no work item is picked', () => {
    expect(changesOf([], 'Say it in the README too.', null, task)).toEqual({
      text: 'Say it in the README too.',
    });
  });

  it('asks a note on nobody’s line, or for a work item that is gone, of the whole task', () => {
    expect(
      changesOf(
        [
          note('a', 'src/index.ts', 1, {number: null, code: 'x', text: 'Hm.'}),
          note('b', 'src/index.ts', 2, {number: 9, code: 'y', text: 'Oh.'}),
        ],
        '',
        null,
        task,
      ),
    ).toEqual({
      text: 'Hm.\n\nsrc/index.ts, line 1:\n> x\n\nOh.\n\nsrc/index.ts, line 2:\n> y',
    });
  });

  it('asks nothing with no notes and nothing but spaces written', () => {
    expect(changesOf([], '  \n ', 1, task)).toEqual({});
  });
});

describe('willDo', () => {
  const items = (...numbers: number[]) =>
    numbers.map(number => ({number, text: 'Rename it.'}));

  it('names the work items that are done again', () => {
    expect(willDo({items: items(1)})).toBe('W1 is done again');
    expect(willDo({items: items(1, 3)})).toBe('W1 and W3 are done again');
    expect(willDo({items: items(1, 2, 3)})).toBe(
      'W1, W2 and W3 are done again',
    );
  });

  it('says a new work item is added for what is asked of the whole task', () => {
    expect(willDo({text: 'Say it in the README.'})).toBe(
      'A new work item is added',
    );
    expect(willDo({items: items(2), text: 'And the README.'})).toBe(
      'W2 is done again, and a new work item is added',
    );
  });

  it('says nothing when nothing is asked', () => {
    expect(willDo({})).toBe('');
  });
});
