import {describe, expect, it} from 'vite-plus/test';
import {aboutLine, commentOn} from '../../testing/notes';
import {
  changesOf,
  inDiffOrder,
  linesOf,
  noteOf,
  stateOf,
  toldOf,
  willDo,
} from './notes';

const CLIENT = 'src/google-client.ts';
const INDEX = 'src/index.ts';
const PATHS = [CLIENT, INDEX];

describe('noteOf', () => {
  it('is the comment under its lines, named by its number', () => {
    const at = {side: 'new', line: 4};
    expect(noteOf(commentOn(3, INDEX, 4, {text: 'Why?'}))).toEqual({
      id: 'comment-3',
      name: 'C3',
      text: 'Why?',
      from: at,
      to: at,
      numbers: {from: 4, to: 4},
      state: 'open',
      outcome: null,
    });
  });
});

describe('stateOf', () => {
  it('is open until it is sent as a request for changes, and done once an agent is through with it', () => {
    const at = new Date();
    expect(stateOf({askedAt: null, doneAt: null})).toBe('open');
    expect(stateOf({askedAt: at, doneAt: null})).toBe('asked');
    expect(stateOf({askedAt: at, doneAt: at})).toBe('done');
    expect(stateOf({askedAt: null, doneAt: at})).toBe('done');
  });
});

describe('linesOf', () => {
  it('is one line, or from the first to the last', () => {
    expect(linesOf({numbers: {from: 4, to: 4}})).toBe('line 4');
    expect(linesOf({numbers: {from: 4, to: 6}})).toBe('lines 4 to 6');
  });
});

describe('inDiffOrder', () => {
  it('orders comments by their file’s place in the diff, then by line', () => {
    const comments = [
      commentOn(1, INDEX, 12),
      commentOn(2, CLIENT, 86),
      commentOn(3, CLIENT, 9),
      commentOn(4, 'README.md', 1),
    ];

    expect(inDiffOrder(comments, PATHS).map(c => c.number)).toEqual([
      3, 2, 1, 4,
    ]);
  });

  it('puts a removed line’s comment before an added one’s at the same number', () => {
    const comments = [
      commentOn(1, INDEX, 4),
      commentOn(2, INDEX, 4, {place: aboutLine('old', 4, '-four')}),
    ];

    expect(inDiffOrder(comments, PATHS).map(c => c.number)).toEqual([2, 1]);
  });
});

describe('changesOf', () => {
  const task = {paths: PATHS, items: [1, 2, 3]};

  it('asks each work item its own comments, by number, each saying the lines it is about, as a diff, in the diff’s order', () => {
    expect(
      changesOf(
        [
          commentOn(1, INDEX, 12, {
            item: 2,
            place: aboutLine('old', 12, "-export {old} from './old';"),
            text: 'Why did this go?',
          }),
          commentOn(2, INDEX, 4, {
            item: 1,
            place: aboutLine('new', 4, ' x'),
            text: 'Rename it.',
          }),
          commentOn(3, CLIENT, 86, {
            item: 1,
            place: {
              from: {side: 'old', line: 84},
              to: {side: 'new', line: 86},
              numbers: {from: 85, to: 86},
              lines: [
                "-      grant_type: 'refresh',",
                "+      grant_type: 'refresh_token',",
                '+      refresh_token: token.refresh,',
              ],
            },
            text: 'Take the grant type from the config.',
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
            'C3: Take the grant type from the config.',
            '',
            'src/google-client.ts, lines 85 to 86:',
            '```diff',
            "-      grant_type: 'refresh',",
            "+      grant_type: 'refresh_token',",
            '+      refresh_token: token.refresh,',
            '```',
            '',
            'C2: Rename it.',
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
            'C1: Why did this go?',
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
    const comment = commentOn(1, 'README.md', 3, {
      item: 1,
      place: aboutLine('new', 3, '+```ts'),
      text: 'Say sh.',
    });

    expect(changesOf([comment], '', null, task).items![0]!.text).toBe(
      'C1: Say sh.\n\nREADME.md, line 3:\n````diff\n+```ts\n````',
    );
  });

  it('asks what was written of the work item picked, before its comments', () => {
    expect(
      changesOf(
        [commentOn(1, INDEX, 2, {item: 3, text: 'No.'})],
        '  Handle a failed sign-in.  ',
        3,
        task,
      ),
    ).toEqual({
      items: [
        {
          number: 3,
          text: 'Handle a failed sign-in.\n\nC1: No.\n\nsrc/index.ts, line 2:\n```diff\n+line 2\n```',
        },
      ],
    });
  });

  it('asks what was written of the whole task when no work item is picked', () => {
    expect(changesOf([], 'Say it in the README too.', null, task)).toEqual({
      text: 'Say it in the README too.',
    });
  });

  it('asks a comment on nobody’s line, or for a work item that is gone, of the whole task', () => {
    expect(
      changesOf(
        [
          commentOn(1, INDEX, 1, {text: 'Hm.'}),
          commentOn(2, INDEX, 2, {item: 9, text: 'Oh.'}),
        ],
        '',
        null,
        task,
      ),
    ).toEqual({
      text: 'C1: Hm.\n\nsrc/index.ts, line 1:\n```diff\n+line 1\n```\n\nC2: Oh.\n\nsrc/index.ts, line 2:\n```diff\n+line 2\n```',
    });
  });

  it('asks nothing with no comments and nothing but spaces written', () => {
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
