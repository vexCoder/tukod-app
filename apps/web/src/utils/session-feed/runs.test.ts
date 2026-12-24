import {describe, expect, it} from 'vite-plus/test';
import type {CallWords} from './call-words';
import type {ActivityItem, FeedItem} from './feed';
import {linesOf, newestFirst, runsOf, shownFeed, summaryOf} from './runs';

const AT = new Date('2026-11-30T14:00:00Z');

const call = (
  id: string,
  target: string,
  status: 'running' | 'done' | 'failed' = 'done',
): ActivityItem => ({
  kind: 'tool',
  id,
  tool: 'other',
  icon: 'tool',
  words: {verb: '', target},
  status,
  at: AT,
});

const end = (id: string, stopped: boolean): ActivityItem => ({
  kind: 'end',
  id,
  stopped,
  ms: 4000,
  tools: 1,
  at: AT,
});

describe('runsOf', () => {
  it('makes calls to the same tool, one after another, one line that counts them', () => {
    const labels = [1, 2, 3].map(n => call(`t${n}`, 'tukod: add_label'));
    const facts = [4, 5].map(n => call(`t${n}`, 'tukod: set_fact'));

    expect(runsOf([...labels, ...facts])).toEqual([
      {
        kind: 'run',
        id: 'run-t1',
        icon: 'tool',
        words: {verb: '', target: 'tukod: add_label'},
        count: 3,
        calls: labels,
        running: false,
        at: AT,
      },
      {
        kind: 'run',
        id: 'run-t4',
        icon: 'tool',
        words: {verb: '', target: 'tukod: set_fact'},
        count: 2,
        calls: facts,
        running: false,
        at: AT,
      },
    ]);
  });

  it('leaves a lone call, and calls to other tools, as they are', () => {
    const read = call('t1', 'a.ts');
    const label = call('t2', 'tukod: add_label');
    const other = call('t3', 'b.ts');

    expect(runsOf([read, label, other])).toEqual([read, label, other]);
  });

  it('shows a failed call on its own, after the run it broke, which counts only those that worked', () => {
    const one = call('t1', 'tukod: add_label');
    const broke = call('t2', 'tukod: add_label', 'failed');
    const two = call('t3', 'tukod: add_label');

    expect(runsOf([one, broke, two])).toEqual([
      expect.objectContaining({kind: 'run', calls: [one, two]}),
      broke,
    ]);
  });

  it('is running while one of its calls still runs', () => {
    const lines = runsOf([
      call('t1', 'tukod: add_label'),
      call('t2', 'tukod: add_label', 'running'),
    ]);

    expect(lines).toEqual([expect.objectContaining({running: true})]);
  });
});

/** A call at a second past AT, over a second later. */
const tool = (
  id: string,
  more: Partial<Extract<ActivityItem, {kind: 'tool'}>> = {},
  second = 0,
): Extract<ActivityItem, {kind: 'tool'}> => ({
  kind: 'tool',
  id,
  tool: 'execute',
  icon: 'command',
  words: {verb: 'Ran', target: `cmd ${id}`, code: true},
  status: 'done',
  at: new Date(AT.getTime() + second * 1000),
  ...(more.status !== 'running' && {
    endedAt: new Date(AT.getTime() + (second + 1) * 1000),
  }),
  ...more,
});

const own = (id: string, name: string, words: CallWords, second = 0) =>
  tool(id, {tool: 'other', icon: 'tool', words, own: name}, second);

const label = (id: string, name: string) =>
  own(id, 'add_label', {verb: 'Added label', target: name});

const thought = (id: string): ActivityItem => ({
  kind: 'thought',
  id,
  text: 'Hm',
  ms: 1000,
  at: AT,
});

const plan = (id: string): ActivityItem => ({
  kind: 'plan',
  id,
  steps: [{text: 'Look', state: 'doing'}],
  at: AT,
});

describe('runsOf, of tukod’s own tools', () => {
  it('counts what they did in words', () => {
    const labels = ['auth', 'db'].map((name, at) => label(`t${at}`, name));

    expect(runsOf(labels)).toEqual([
      expect.objectContaining({
        kind: 'run',
        words: {verb: 'Added 2 labels'},
        count: null,
        calls: labels,
      }),
    ]);
  });
});

describe('linesOf', () => {
  it('folds three calls in a row or more, from the first one’s start to the last one’s end', () => {
    const calls = [tool('a', {}, 0), tool('b', {}, 10), tool('c', {}, 40)];

    expect(linesOf(calls)).toEqual([
      {
        kind: 'fold',
        id: 'fold-a',
        summary: 'Ran 3 commands',
        running: false,
        doing: 'Ran cmd c',
        ms: 41_000,
        at: new Date(AT.getTime() + 41_000),
        lines: calls,
      },
    ]);
  });

  it('leaves one or two as they are', () => {
    const calls = [tool('a'), tool('b')];

    expect(linesOf(calls)).toEqual(calls);
  });

  it('folds in what was thought, allowed and marked between calls, not before the first or after the last', () => {
    const allowed: ActivityItem = {
      kind: 'permission',
      id: 'p',
      toolCallId: 'b',
      title: 'cmd b',
      answer: 'allow',
      at: AT,
    };
    const marked: ActivityItem = {
      kind: 'note',
      id: 'm',
      tone: 'quiet',
      text: 'Marked T1 ✓',
      at: AT,
      shows: {kind: 'marked', number: 1, passed: true, note: null},
    };
    const inside = [
      tool('a'),
      thought('t1'),
      allowed,
      tool('b'),
      marked,
      tool('c'),
    ];

    expect(linesOf([thought('t0'), ...inside, thought('t2')])).toEqual([
      thought('t0'),
      expect.objectContaining({kind: 'fold', lines: inside}),
      thought('t2'),
    ]);
  });

  it('starts a new group at anything else that happened', () => {
    const asked: ActivityItem = {
      kind: 'note',
      id: 'q',
      tone: 'needs-you',
      text: 'Asked Q1',
      at: AT,
    };
    const calls = [tool('a'), tool('b'), asked, tool('c'), tool('d')];

    // Four calls, but never three in a row.
    expect(linesOf(calls)).toEqual(calls);
  });

  it('keeps one that failed out in the open, and out of the count', () => {
    const failed = tool('x', {status: 'failed'});

    expect(linesOf([tool('a'), failed, tool('b'), tool('c')])).toEqual([
      expect.objectContaining({
        kind: 'fold',
        summary: 'Ran 3 commands',
        lines: [tool('a'), tool('b'), tool('c')],
      }),
      failed,
    ]);
    // Too few worked to fold.
    expect(linesOf([tool('a'), failed, tool('b')])).toEqual([
      tool('a'),
      failed,
      tool('b'),
    ]);
  });

  it('keeps only the plan as it is now, after the fold', () => {
    expect(
      linesOf([tool('a'), plan('p1'), tool('b'), plan('p2'), tool('c')]),
    ).toEqual([
      expect.objectContaining({
        kind: 'fold',
        lines: [tool('a'), tool('b'), tool('c')],
      }),
      plan('p2'),
    ]);
  });

  it('is one line while they run too, saying what the newest one does', () => {
    const [line] = linesOf([
      tool('a'),
      own('b', 'get_board', {verb: 'Read the board'}),
      tool('c'),
      tool('d', {status: 'running', says: 'Compare Raymond’s branch'}),
    ]);

    expect(line).toMatchObject({
      kind: 'fold',
      summary: 'Running 3 commands, using 1 tool',
      running: true,
      doing: 'Compare Raymond’s branch',
      ms: null,
      at: null,
    });
  });

  it('says one tool of tukod’s again and again in its own words, with no fold around it', () => {
    const labels = Array.from({length: 14}, (_, at) =>
      label(`t${at}`, `n${at}`),
    );

    expect(linesOf(labels)).toEqual([
      expect.objectContaining({kind: 'run', words: {verb: 'Added 14 labels'}}),
    ]);
    // Among others, it is one line in the fold.
    expect(linesOf([tool('a'), ...labels])).toEqual([
      expect.objectContaining({
        kind: 'fold',
        summary: 'Ran 1 command, used 14 tools',
        lines: [
          tool('a'),
          expect.objectContaining({
            kind: 'run',
            words: {verb: 'Added 14 labels'},
          }),
        ],
      }),
    ]);
  });
});

describe('linesOf, with questions', () => {
  const asked = (number: number): ActivityItem => ({
    kind: 'note',
    id: `q${number}`,
    tone: 'needs-you',
    text: `Asked Q${number}: ?`,
    at: new Date(AT.getTime() + number * 1000),
    shows: {
      kind: 'asked',
      taskId: 't1',
      number,
      question: '?',
      answer: null,
    },
  });
  const ask = (
    id: string,
    status: 'running' | 'done' | 'failed' = 'done',
  ): ActivityItem => ({
    ...tool(id, {tool: 'other', status}),
    own: 'ask_question',
  });

  it('makes the questions asked in a row one line, without the calls that asked them', () => {
    const [q1, q2, q3] = [asked(1), asked(2), asked(3)] as const;

    expect(
      linesOf([ask('a'), q1, ask('b'), q2, ask('c'), q3, tool('d')]),
    ).toEqual([
      {
        kind: 'asked',
        id: 'asked-q1',
        questions: [q1, q2, q3],
        at: new Date(AT.getTime() + 3000),
      },
      tool('d'),
    ]);
  });

  it('leaves a lone question a line of its own, and shows a call that failed', () => {
    const failed = ask('b', 'failed');

    expect(linesOf([ask('a'), asked(1), failed])).toEqual([asked(1), failed]);
  });
});

describe('summaryOf', () => {
  const edit = (id: string, ...files: string[]) =>
    tool(id, {tool: 'edit', files});

  it('counts commands, and the files read and edited once each, then says the rest', () => {
    const calls = [
      edit('a', 'a.ts'),
      edit('b', 'a.ts'),
      edit('c', 'b.ts', 'c.ts'),
      tool('d'),
      tool('e', {tool: 'read', files: ['a.ts']}),
      tool('f', {tool: 'read', files: ['a.ts']}),
      tool('g', {tool: 'search', icon: 'search'}),
      tool('h', {tool: 'search', icon: 'search'}),
      tool('i', {tool: 'fetch', icon: 'web'}),
      tool('j', {tool: 'think', icon: 'helper'}),
      own('k', 'get_board', {verb: 'Read the board'}),
    ];

    expect(summaryOf(calls, false)).toBe(
      'Ran 1 command, read 1 file, edited 3 files, searched the files, searched the web, asked a helper, used 1 tool',
    );
    expect(summaryOf(calls, true)).toBe(
      'Running 1 command, reading 1 file, editing 3 files, searching the files, searching the web, asking a helper, using 1 tool',
    );
  });

  it('starts with what there is', () => {
    const read = tool('a', {tool: 'read', files: ['a.ts']});
    const helper = tool('b', {tool: 'think', icon: 'helper'});
    expect(summaryOf([edit('a', 'a.ts')], false)).toBe('Edited 1 file');
    expect(summaryOf([edit('a', 'a.ts')], true)).toBe('Editing 1 file');
    expect(summaryOf([read], false)).toBe('Read 1 file');
    expect(summaryOf([helper, {...helper, id: 'c'}], false)).toBe(
      'Asked 2 helpers',
    );
  });
});

describe('newestFirst', () => {
  const at = (second: number) => new Date(AT.getTime() + second * 1000);
  const idsOf = (lines: ReadonlyArray<{id: string}>) => lines.map(l => l.id);

  it('goes by when each ended, one still running before them all', () => {
    const lines = [
      tool('runs', {status: 'running'}, 0),
      tool('long', {endedAt: at(9)}, 0),
      tool('b', {endedAt: at(2)}, 1),
      tool('c', {}, 3),
    ];

    expect(idsOf(newestFirst(lines))).toEqual(['runs', 'long', 'c', 'b']);
  });

  it('turns what each opens to around too', () => {
    const [fold] = newestFirst(
      linesOf([
        label('a', 'one'),
        label('b', 'two'),
        tool('c', {}, 2),
        tool('d', {tool: 'read'}, 3),
      ]),
    );

    expect(fold).toMatchObject({
      kind: 'fold',
      lines: [
        {id: 'd'},
        {id: 'c'},
        {kind: 'run', calls: [{id: 'b'}, {id: 'a'}]},
      ],
    });
  });
});

describe('shownFeed', () => {
  it('leaves out a turn that ended as it should, keeping one that was stopped', () => {
    const label = call('t1', 'tukod: add_label');
    const feed: FeedItem[] = [
      {kind: 'activity', id: 'a1', items: [label, end('e1', false)]},
      {kind: 'activity', id: 'a2', items: [end('e2', false)]},
      {kind: 'activity', id: 'a3', items: [end('e3', true)]},
    ];

    expect(shownFeed(feed)).toEqual([
      {kind: 'activity', id: 'a1', items: [label]},
      {kind: 'activity', id: 'a3', items: [end('e3', true)]},
    ]);
  });
});
