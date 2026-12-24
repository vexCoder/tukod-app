import {describe, expect, it} from 'vite-plus/test';
import type {ActivityItem, CallOpens, FeedItem} from './feed';
import {partsOfFeed} from './search';

const at = new Date('2026-11-30T14:04:00');
/** Markdown's words, as far as these tests write any. */
const words = (markdown: string) => markdown.replaceAll('*', '');

const command = (n: number): ActivityItem => ({
  kind: 'tool',
  id: `t${n}`,
  tool: 'execute',
  icon: 'command',
  words: {verb: 'Ran', target: `pnpm step${n} --all`, code: true},
  says: `Do step ${n}`,
  status: 'done',
  opens: {
    kind: 'command',
    command: `pnpm step${n} --all`,
    output: `step ${n} is **done**`,
    json: false,
  },
  at,
  endedAt: at,
});
const activity = (...items: ActivityItem[]): FeedItem => ({
  kind: 'activity',
  id: 'a1',
  items,
});
const parts = (...items: FeedItem[]) => partsOfFeed(items, words);

describe('partsOfFeed', () => {
  it('has what you and the agent said, the agent’s without its marks', () => {
    expect(
      parts(
        {kind: 'you', id: 'y1', text: '**why**', where: null, at},
        {kind: 'agent', id: 'm1', text: '**So**', at, streaming: false},
      ),
    ).toEqual([
      {id: 'y1', text: '**why**', inside: []},
      {id: 'm1', text: 'So', inside: []},
    ]);
  });

  it('has a command’s words on its line, and the whole of it with its output in what it opens to', () => {
    expect(parts(activity(command(1)))).toEqual([
      {id: 't1', text: 'Do step 1', inside: []},
      {
        id: 't1 detail',
        text: 'pnpm step1 --all\nstep 1 is **done**',
        inside: ['t1'],
      },
    ]);
  });

  it('has what a call was about, and the file, the change or the words it opens to', () => {
    const opening = (opens: CallOpens): ActivityItem => ({
      ...(command(1) as Extract<ActivityItem, {kind: 'tool'}>),
      says: undefined,
      words: {verb: 'Read', target: 'a.ts', code: true, about: 'lines 4–5'},
      opens,
    });
    const textsOf = (opens: CallOpens) =>
      parts(activity(opening(opens))).map(part => part.text);

    expect(
      textsOf({kind: 'file', path: 'src/a.ts', text: 'let a;', from: 4}),
    ).toEqual(['Read a.ts lines 4–5', 'src/a.ts\nlet a;']);
    expect(
      textsOf({
        kind: 'changes',
        files: [
          {
            path: 'src/a.ts',
            lines: [
              {kind: 'remove', text: 'let a;'},
              null,
              {kind: 'add', text: 'let b;'},
            ],
          },
        ],
      })[1],
    ).toBe('src/a.ts\nlet a;\nlet b;');
    expect(textsOf({kind: 'markdown', text: '**So**'})[1]).toBe('So');
    expect(textsOf({kind: 'plain', text: '**a**'})[1]).toBe('**a**');
  });

  it('has what a fold holds, each inside all that must open', () => {
    const [head, ...held] = parts(activity(command(1), command(2), command(3)));

    expect(head).toMatchObject({text: 'Ran 3 commands', inside: []});
    expect(held.map(p => [p.id, p.inside])).toEqual([
      ['t1', [head!.id]],
      ['t1 detail', [head!.id, 't1']],
      ['t2', [head!.id]],
      ['t2 detail', [head!.id, 't2']],
      ['t3', [head!.id]],
      ['t3 detail', [head!.id, 't3']],
    ]);
  });

  it('has a thought, a question with its answer and why it failed', () => {
    expect(
      parts(
        activity(
          {kind: 'thought', id: 'h1', text: 'Maybe the token', ms: 1, at},
          {
            kind: 'note',
            id: 'n1',
            tone: 'quiet',
            text: 'Asked Q1: Where?',
            at,
            shows: {
              kind: 'asked',
              taskId: 't1',
              number: 1,
              question: 'Where?',
              answer: 'The keychain',
            },
          },
          {kind: 'failed', id: 'f1', message: 'It crashed', at},
        ),
      ).filter(p => p.text !== ''),
    ).toEqual([
      {id: 'h1 detail', text: 'Maybe the token', inside: ['h1']},
      {id: 'n1', text: 'Asked\nQ1\nWhere?\nThe keychain', inside: []},
      {id: 'f1', text: 'It crashed', inside: []},
    ]);
  });

  it('has the questions asked in a row, each in their fold, with its answer', () => {
    const asked = (id: string, number: number, answer: string | null) => ({
      kind: 'note' as const,
      id,
      tone: 'quiet' as const,
      text: `Asked Q${number}: Where?`,
      at,
      shows: {
        kind: 'asked' as const,
        taskId: 't1',
        number,
        question: 'Where?',
        answer,
      },
    });
    expect(
      parts(activity(asked('n1', 1, 'The keychain'), asked('n2', 2, null))),
    ).toEqual([
      {id: 'asked-n1', text: 'Asked 2 questions', inside: []},
      {
        id: 'n1',
        text: 'Asked\nQ1\nWhere?\nThe keychain',
        inside: ['asked-n1'],
      },
      {id: 'n2', text: 'Asked\nQ2\nWhere?', inside: ['asked-n1']},
    ]);
  });

  it('has the answers you sent as they show, not as they were told', () => {
    expect(
      parts({
        kind: 'you',
        id: 'y1',
        text: 'The person answered Q1',
        where: null,
        at,
        answers: [
          {question: 'Where?', answer: 'The keychain', was: 'A file'},
          {question: 'When?', answer: null},
        ],
      }),
    ).toEqual([
      {
        id: 'y1',
        text: 'Where?\nA file\nThe keychain\nWhen?\nSkipped for now',
        inside: [],
      },
    ]);
  });
});
