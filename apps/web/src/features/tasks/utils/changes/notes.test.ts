import {describe, expect, it} from 'vite-plus/test';
import {aboutLine} from '../../testing/notes';
import {changesOf, inDiffOrder, type ReviewNote, toldOf, willDo} from './notes';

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
    ...aboutLine('new', line, `+line ${line}`),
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
      note('removed', 'src/index.ts', 4, aboutLine('old', 4, '-four')),
    ];

    expect(inDiffOrder(notes, PATHS).map(n => n.id)).toEqual([
      'removed',
      'added',
    ]);
  });
});

describe('changesOf', () => {
  const task = {paths: PATHS, items: [1, 2, 3]};

  it('asks each work item its own notes, by number, each saying the lines it is about, as a diff, in the diff’s order', () => {
    expect(
      changesOf(
        [
          note('a', 'src/index.ts', 12, {
            number: 2,
            ...aboutLine('old', 12, "-export {old} from './old';"),
            text: 'Why did this go?',
          }),
          note('b', 'src/index.ts', 4, {
            ...aboutLine('new', 4, ' x'),
            text: 'Rename it.',
          }),
          note('c', 'src/google-client.ts', 86, {
            from: {side: 'old', line: 84},
            to: {side: 'new', line: 86},
            numbers: {from: 85, to: 86},
            lines: [
              "-      grant_type: 'refresh',",
              "+      grant_type: 'refresh_token',",
              '+      refresh_token: token.refresh,',
            ],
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
            'src/google-client.ts, lines 85 to 86:',
            '```diff',
            "-      grant_type: 'refresh',",
            "+      grant_type: 'refresh_token',",
            '+      refresh_token: token.refresh,',
            '```',
            '',
            'Rename it.',
            '',
            'src/index.ts, line 4:',
            '```diff',
            ' x',
            '```',
          ].join('\n'),
        },
        {
          number: 2,
          text: [
            'Why did this go?',
            '',
            'src/index.ts, line 12 (removed):',
            '```diff',
            "-export {old} from './old';",
            '```',
          ].join('\n'),
        },
      ],
    });
  });

  it('fences lines that have a fence of their own with a longer one', () => {
    const lines = aboutLine('new', 3, '+```ts');

    expect(
      changesOf(
        [note('a', 'README.md', 3, {...lines, text: 'Say sh.'})],
        '',
        null,
        task,
      ).items![0]!.text,
    ).toBe('Say sh.\n\nREADME.md, line 3:\n````diff\n+```ts\n````');
  });

  it('asks what was written of the work item picked, before its notes', () => {
    expect(
      changesOf(
        [note('a', 'src/index.ts', 2, {number: 3, text: 'No.'})],
        '  Handle a failed sign-in.  ',
        3,
        task,
      ),
    ).toEqual({
      items: [
        {
          number: 3,
          text: 'Handle a failed sign-in.\n\nNo.\n\nsrc/index.ts, line 2:\n```diff\n+line 2\n```',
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
          note('a', 'src/index.ts', 1, {number: null, text: 'Hm.'}),
          note('b', 'src/index.ts', 2, {number: 9, text: 'Oh.'}),
        ],
        '',
        null,
        task,
      ),
    ).toEqual({
      text: 'Hm.\n\nsrc/index.ts, line 1:\n```diff\n+line 1\n```\n\nOh.\n\nsrc/index.ts, line 2:\n```diff\n+line 2\n```',
    });
  });

  it('asks nothing with no notes and nothing but spaces written', () => {
    expect(changesOf([], '  \n ', 1, task)).toEqual({});
  });
});

describe('toldOf', () => {
  const doers = new Map([
    [1, 'Build'],
    [2, 'Docs'],
  ]);
  const items = (...numbers: number[]) =>
    numbers.map(number => ({number, text: 'Rename it.'}));

  it('is the agent that last did each work item, each once', () => {
    expect(toldOf({items: items(1, 2)}, doers, 'Reviewer')).toEqual([
      'Build',
      'Docs',
    ]);
    expect(toldOf({items: items(1)}, doers, 'Reviewer')).toEqual(['Build']);
  });

  it('is the one that answers for the task as a whole, and for a work item none did', () => {
    expect(toldOf({text: 'Hm.'}, doers, 'Reviewer')).toEqual(['Reviewer']);
    expect(toldOf({items: items(1, 3), text: 'Hm.'}, doers, 'Build')).toEqual([
      'Build',
    ]);
    expect(toldOf({items: items(3)}, doers, null)).toEqual([]);
  });
});

describe('willDo', () => {
  const items = (...numbers: number[]) =>
    numbers.map(number => ({number, text: 'Rename it.'}));

  it('says what is sent to whom, and which work items are done again', () => {
    expect(
      willDo({items: items(1, 3)}, {notes: 3, written: false, told: ['Build']}),
    ).toBe('Sends 3 comments to Build. W1 and W3 are done again.');
    expect(
      willDo(
        {items: items(1), text: 'Hm.'},
        {notes: 1, written: true, told: ['Build', 'Docs']},
      ),
    ).toBe(
      'Sends what you wrote and 1 comment to Build and Docs. W1 is done again.',
    );
  });

  it('names no work item for what is asked of the whole task', () => {
    expect(
      willDo({text: 'Hm.'}, {notes: 0, written: true, told: ['Build']}),
    ).toBe('Sends what you wrote to Build.');
  });

  it('says it is kept while no agent can be told', () => {
    expect(
      willDo({items: items(1)}, {notes: 1, written: false, told: null}),
    ).toBe('Kept until work starts.');
  });

  it('says nothing when nothing is asked', () => {
    expect(willDo({}, {notes: 0, written: false, told: ['Build']})).toBe('');
  });
});
