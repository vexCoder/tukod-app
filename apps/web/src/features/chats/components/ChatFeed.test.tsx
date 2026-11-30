import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {ActivityItem, FeedItem} from '../utils/feed';
import {ChatFeed, clockOf, tookOf} from './ChatFeed';

/** 14:07 where the test runs, as the chat shows times. */
const AT = new Date(2026, 10, 30, 14, 7);

/** One run of activity: these lines, in order. */
const activity = (...items: ActivityItem[]): FeedItem => ({
  kind: 'activity',
  id: 'a1',
  items,
});

/** The text of the line that holds `text`, from its verb to its time. */
const lineWith = (text: string) =>
  page.getByText(text, {exact: true}).element().closest('.items-center')
    ?.parentElement?.textContent;

describe('clockOf', () => {
  it('reads a time as hours and minutes on a 24-hour clock', () => {
    expect(clockOf(AT)).toBe('14:07');
    expect(clockOf(new Date(2026, 10, 30, 9, 5))).toBe('09:05');
  });
});

describe('tookOf', () => {
  it('reads under a minute as seconds, rounded', () => {
    expect(tookOf(0)).toBe('0s');
    expect(tookOf(6_400)).toBe('6s');
    expect(tookOf(6_600)).toBe('7s');
    expect(tookOf(59_400)).toBe('59s');
  });

  it('reads a minute or more as minutes and seconds', () => {
    expect(tookOf(64_000)).toBe('1m 4s');
    expect(tookOf(600_000)).toBe('10m 0s');
  });

  it('reads a negative time as none', () => {
    expect(tookOf(-5_000)).toBe('0s');
  });
});

describe('ChatFeed', () => {
  it('shows your message with its time and where you were', async () => {
    await render(
      <ChatFeed
        items={[
          {
            kind: 'you',
            id: 'y1',
            text: 'How does the board\npick a session?',
            where: "TUK-12's board",
            at: AT,
          },
        ]}
      />,
    );

    const message = page.getByRole('article', {name: 'You at 14:07'});
    await expect.element(message).toBeVisible();
    await expect.element(message.getByText('on TUK-12 · Board')).toBeVisible();
    await expect
      .element(message.getByText('How does the board pick a session?'))
      .toBeVisible();
  });

  it('shows the agent’s words by its name, with its fenced code as code', async () => {
    await render(
      <ChatFeed
        agent="Codex"
        items={[
          {
            kind: 'agent',
            id: 'g1',
            text: 'Run this:\n```bash\npnpm test\n```\nThen look at the output.',
            at: AT,
            streaming: false,
          },
        ]}
      />,
    );

    const message = page.getByRole('article', {name: 'Codex at 14:07'});
    await expect.element(message.getByText('Run this:')).toBeVisible();
    await expect
      .element(message.getByText('Then look at the output.'))
      .toBeVisible();
    const code = message.getByRole('figure').element();
    expect(code.querySelector('figcaption')?.textContent).toBe('bash');
    expect(code.querySelector('pre')?.textContent).toBe('pnpm test');
    expect(message.getByRole('figure').elements()).toHaveLength(1);
  });

  it('names the agent Claude Code unless told otherwise, and gives no time to words still streaming', async () => {
    await render(
      <ChatFeed
        items={[
          {
            kind: 'agent',
            id: 'g1',
            text: 'Each column',
            at: null,
            streaming: true,
          },
        ]}
      />,
    );

    await expect
      .element(page.getByRole('article', {name: 'Claude Code', exact: true}))
      .toBeVisible();
  });

  it('says how long a thought took, or only that it was one', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            {kind: 'thought', id: 't1', text: 'Hmm', ms: 64_000, at: AT},
            {kind: 'thought', id: 't2', text: 'Hmm', ms: null, at: AT},
          ),
        ]}
      />,
    );

    await expect.element(page.getByText('Thought for 1m 4s')).toBeVisible();
    await expect
      .element(page.getByText('Thought', {exact: true}))
      .toBeVisible();
  });

  it('shows a tool call’s verb, target and whether it runs, failed or is done', async () => {
    const tool = (
      id: string,
      status: 'running' | 'done' | 'failed',
      target: string,
    ): ActivityItem => ({
      kind: 'tool',
      id,
      tool: 'execute',
      verb: 'Ran',
      target,
      status,
      output: '',
      at: AT,
    });
    await render(
      <ChatFeed
        items={[
          activity(
            tool('t1', 'running', 'pnpm test'),
            tool('t2', 'failed', 'pnpm lint'),
            tool('t3', 'done', 'pnpm build'),
          ),
        ]}
      />,
    );

    expect(lineWith('pnpm test')).toBe('Ranpnpm test');
    const markOf = (target: string) =>
      page
        .getByText(target, {exact: true})
        .element()
        .parentElement?.querySelector('[aria-label]')
        ?.getAttribute('aria-label');
    expect(markOf('pnpm test')).toBe('running');
    expect(markOf('pnpm lint')).toBe('failed');
    expect(markOf('pnpm build')).toBe('done');
  });

  it('opens a tool call’s output, line by line', async () => {
    await render(
      <ChatFeed
        items={[
          activity({
            kind: 'tool',
            id: 't1',
            tool: 'execute',
            verb: 'Ran',
            target: 'pnpm test',
            status: 'failed',
            output: '1 failed\n2 passed',
            at: AT,
          }),
        ]}
      />,
    );

    await page.getByRole('button', {name: /pnpm test/}).click();

    await expect.element(page.getByText('1 failed')).toBeVisible();
    await expect.element(page.getByText('2 passed')).toBeVisible();
  });

  it('asks what to answer a permission, and tells which', async () => {
    const onAnswer =
      vi.fn<(toolCallId: string, decision: 'allow' | 'reject') => void>();
    await render(
      <ChatFeed
        onAnswer={onAnswer}
        items={[
          activity({
            kind: 'permission',
            id: 'p1',
            toolCallId: 't9',
            title: 'pnpm db:migrate',
            answer: null,
            at: AT,
          }),
        ]}
      />,
    );

    await page.getByRole('button', {name: 'Allow'}).click();
    await page.getByRole('button', {name: 'Reject'}).click();

    expect(onAnswer.mock.calls).toEqual([
      ['t9', 'allow'],
      ['t9', 'reject'],
    ]);
  });

  it('says how a permission was answered', async () => {
    const answered = (
      id: string,
      answer: 'allow' | 'reject' | 'cancelled',
    ): ActivityItem => ({
      kind: 'permission',
      id,
      toolCallId: id,
      title: `pnpm ${id}`,
      answer,
      at: AT,
    });
    await render(
      <ChatFeed
        items={[
          activity(
            answered('one', 'allow'),
            answered('two', 'reject'),
            answered('three', 'cancelled'),
          ),
        ]}
      />,
    );

    expect(lineWith('pnpm one')).toBe('Allowedpnpm one14:07');
    expect(lineWith('pnpm two')).toBe('Rejectedpnpm two14:07');
    expect(lineWith('pnpm three')).toBe('Not answeredpnpm three14:07');
    expect(page.getByRole('button', {name: 'Allow'}).elements()).toEqual([]);
  });

  it('counts a plan’s steps done, with its steps shown', async () => {
    await render(
      <ChatFeed
        items={[
          activity({
            kind: 'plan',
            id: 'p1',
            steps: [
              {text: 'Read the board', state: 'done'},
              {text: 'Write the test', state: 'doing'},
              {text: 'Fix it', state: 'todo'},
            ],
            at: AT,
          }),
        ]}
      />,
    );

    await expect
      .element(page.getByRole('button', {name: /Plan/}))
      .toHaveTextContent('Plan1/3');
    await expect.element(page.getByText('Write the test')).toBeVisible();
  });

  it('says how a turn ended: done or stopped, how long it took and its tool calls', async () => {
    const end = (
      id: string,
      stopped: boolean,
      ms: number | null,
      tools: number,
    ): ActivityItem => ({kind: 'end', id, stopped, ms, tools, at: AT});
    await render(
      <ChatFeed
        items={[
          {kind: 'activity', id: 'a1', items: [end('e1', false, 64_000, 3)]},
          {kind: 'activity', id: 'a2', items: [end('e2', true, null, 1)]},
          {kind: 'activity', id: 'a3', items: [end('e3', false, 6_000, 0)]},
        ]}
      />,
    );

    expect(
      page
        .getByText(/^(Done|Stopped)$/)
        .elements()
        .map(e => e.parentElement?.textContent),
    ).toEqual(['Done1m 4s · 3 tool calls', 'Stopped1 tool call', 'Done6s']);
  });

  it('shows why a turn failed, and a note, each with its time', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            {kind: 'failed', id: 'f1', message: 'The agent quit.', at: AT},
            {
              kind: 'note',
              id: 'n1',
              tone: 'needs-you',
              text: 'Q2 asked',
              at: AT,
            },
          ),
        ]}
      />,
    );

    expect(lineWith('The agent quit.')).toBe('The agent quit.14:07');
    expect(lineWith('Q2 asked')).toBe('Q2 asked14:07');
  });

  it('shows how long the agent has been thinking, with what it thinks', async () => {
    await render(
      <ChatFeed
        items={[
          {
            kind: 'thinking',
            id: 'th',
            text: 'The board service writes each move',
            since: new Date(Date.now() - 6_000),
          },
        ]}
      />,
    );

    await expect.element(page.getByText('Thinking…')).toBeVisible();
    await expect.element(page.getByText('6s')).toBeVisible();
    await expect
      .element(page.getByText('The board service writes each move'))
      .toBeVisible();
  });
});
