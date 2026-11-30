import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {ActivityItem, FeedItem} from './feed';
import {firstWords, lineOf} from './line';

// Its contract: the permission questions in the feed not yet answered, oldest first.
const openPermissions = vi.hoisted(() =>
  vi.fn<(items: readonly FeedItem[]) => ActivityItem[]>(items =>
    items.flatMap(item =>
      item.kind === 'activity'
        ? item.items.filter(a => a.kind === 'permission' && a.answer === null)
        : [],
    ),
  ),
);
vi.mock('./feed', () => ({openPermissions}));

const AT = new Date('2026-11-30T14:07:00Z');

const you = (id: string, text: string): FeedItem => ({
  kind: 'you',
  id,
  text,
  where: null,
  at: AT,
});
const agent = (id: string, text: string, streaming = false): FeedItem => ({
  kind: 'agent',
  id,
  text,
  at: streaming ? null : AT,
  streaming,
});
const run = (id: string, ...items: ActivityItem[]): FeedItem => ({
  kind: 'activity',
  id,
  items,
});
const tool = (
  id: string,
  status: 'running' | 'done' | 'failed' = 'running',
): ActivityItem => ({
  kind: 'tool',
  id,
  tool: 'execute',
  verb: 'Ran',
  target: 'pnpm test',
  status,
  output: '',
  at: AT,
});
const end = (id: string): ActivityItem => ({
  kind: 'end',
  id,
  stopped: false,
  ms: 1000,
  tools: 1,
  at: AT,
});
const asked = (
  id: string,
  title: string,
  answer: 'allow' | null = null,
): ActivityItem => ({
  kind: 'permission',
  id,
  toolCallId: `t-${id}`,
  title,
  answer,
  at: AT,
});

beforeEach(() => {
  openPermissions.mockClear();
});

describe('lineOf', () => {
  it('says what a waiting agent asks to run, the latest it asked', () => {
    const items = [
      you('p1', 'Merge it'),
      run('a1', asked('q1', 'git fetch', 'allow'), asked('q2', 'git merge')),
    ];

    expect(lineOf(items, 'waiting')).toEqual({
      tone: 'needs-you',
      mark: 'asks',
      text: 'Asks to run',
      code: 'git merge',
      id: 'q2',
    });
    expect(openPermissions).toHaveBeenCalledWith(items);
  });

  it('says it waits for you while what it asks hasn’t come yet', () => {
    expect(lineOf([], 'waiting')).toEqual({
      tone: 'needs-you',
      mark: 'asks',
      text: 'Waits for you',
      id: 'waits',
    });
  });

  it('shows the thought streaming in while the agent thinks', () => {
    expect(
      lineOf(
        [
          you('p1', 'How?'),
          {kind: 'thinking', id: 'draft', text: 'The board writes', since: AT},
        ],
        'working',
      ),
    ).toEqual({
      tone: 'working',
      mark: 'thinking',
      text: 'Thinking · The board writes',
      id: 'thinking',
    });
  });

  it('shows the tool call an agent is on while it works', () => {
    expect(
      lineOf([you('p1', 'Test it'), run('a1', tool('c1'))], 'working'),
    ).toEqual({
      tone: 'working',
      mark: 'execute',
      text: 'Ran pnpm test',
      id: 'c1',
    });
  });

  it('shows the agent as thinking once you have said something and it has done nothing yet', () => {
    expect(lineOf([you('p1', 'Hello')], 'working')).toEqual({
      tone: 'working',
      mark: 'thinking',
      text: 'Thinking…',
      id: 'after-p1',
    });
  });

  it('shows the agent as thinking on what the board told it, which isn’t the person’s first words', () => {
    const told: FeedItem = {
      kind: 'board',
      id: 'b1',
      text: 'W1 has come into "In progress".',
      column: 'In progress',
      at: AT,
    };

    expect(lineOf([told], 'working')).toEqual({
      tone: 'working',
      mark: 'thinking',
      text: 'Thinking…',
      id: 'after-b1',
    });
    expect(lineOf([told], 'idle')).toBeNull();
    expect(firstWords([told, you('p1', 'Hello')])).toBe('Hello');
  });

  it('shows what the agent last said once its turn is over', () => {
    expect(
      lineOf(
        [
          you('p1', 'Look over the repo'),
          run('a1', tool('c1', 'done')),
          agent('m1', 'Wrote down 9 facts.'),
          run('a2', end('s1')),
        ],
        'idle',
      ),
    ).toEqual({
      tone: 'quiet',
      mark: null,
      text: 'Wrote down 9 facts.',
      id: 'm1',
    });
  });

  it('shows the words streaming in, as working, while the agent writes', () => {
    expect(
      lineOf([you('p1', 'Go'), agent('draft', 'Each column', true)], 'working'),
    ).toEqual({tone: 'working', mark: null, text: 'Each column', id: 'draft'});
  });

  it('shows a failed turn in red, over what was said before it', () => {
    expect(
      lineOf(
        [
          agent('m1', 'On it.'),
          run('a1', {
            kind: 'failed',
            id: 'f1',
            message: 'Log in to Claude Code first.',
            at: AT,
          }),
          run('a2', end('s1')),
        ],
        'idle',
      ),
    ).toEqual({
      tone: 'failed',
      mark: 'failed',
      text: 'Log in to Claude Code first.',
      id: 'f1',
    });
  });

  it('shows a failed check in red and a question asked in orange, even once idle', () => {
    expect(
      lineOf(
        [
          run('a1', {
            kind: 'note',
            id: 'n1',
            tone: 'failed',
            text: 'Check failed · pnpm lint, exit 1',
            at: AT,
          }),
        ],
        'idle',
      ),
    ).toEqual({
      tone: 'failed',
      mark: 'failed',
      text: 'Check failed · pnpm lint, exit 1',
      id: 'n1',
    });
    expect(
      lineOf(
        [
          run('a1', {
            kind: 'note',
            id: 'n2',
            tone: 'needs-you',
            text: 'Asked Q1: Which pages?',
            at: AT,
          }),
        ],
        'idle',
      ),
    ).toEqual({
      tone: 'needs-you',
      mark: 'note',
      text: 'Asked Q1: Which pages?',
      id: 'n2',
    });
  });

  it('passes over tool calls and quiet notes once idle, to what was said', () => {
    expect(
      lineOf(
        [
          agent('m1', 'Moving it on.'),
          run('a1', tool('c1', 'done'), {
            kind: 'note',
            id: 'n1',
            tone: 'quiet',
            text: 'Moved from Todo to Review',
            at: AT,
          }),
        ],
        'idle',
      ),
    ).toEqual({tone: 'quiet', mark: null, text: 'Moving it on.', id: 'm1'});
  });

  it('passes over a tool call cut short once idle, to what was said before it', () => {
    expect(
      lineOf(
        [
          agent('m1', 'Running the tests next.'),
          you('p1', 'Go'),
          run('a1', tool('c1')),
        ],
        'idle',
      ),
    ).toEqual({
      tone: 'quiet',
      mark: null,
      text: 'Running the tests next.',
      id: 'm1',
    });
  });

  it('has no line for a session with nothing in it', () => {
    expect(lineOf([], 'idle')).toBeNull();
    expect(lineOf([you('p1', 'Hello')], 'idle')).toBeNull();
  });
});

describe('firstWords', () => {
  it('is what the person said first', () => {
    expect(
      firstWords([
        you('p1', 'Look over the repo'),
        agent('m1', 'Done.'),
        you('p2', 'Thanks'),
      ]),
    ).toBe('Look over the repo');
  });

  it('is null before they said anything', () => {
    expect(firstWords([agent('m1', 'Hello')])).toBeNull();
    expect(firstWords([])).toBeNull();
  });
});
