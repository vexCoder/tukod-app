import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {ActivityItem, FeedItem} from '@/utils/session-feed/feed';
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

/** The line on the rail that holds `text`, from its icon to its time. */
const railLine = (text: string) =>
  page.getByText(text, {exact: true}).element().closest('.min-h-22');

/** The colours of the column marks on the line that holds `text`, in order. */
const marksBy = (text: string) =>
  [...(railLine(text)?.querySelectorAll('[data-color]') ?? [])].map(mark =>
    mark.getAttribute('data-color'),
  );

/** A note the board logged, which says more than its words. */
const note = (
  id: string,
  tone: 'failed' | 'quiet',
  text: string,
  shows: Extract<ActivityItem, {kind: 'note'}>['shows'],
): ActivityItem => ({kind: 'note', id, tone, text, at: AT, shows});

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
  it('shows the pictures that went with your message, or with what the workflow sent', async () => {
    const dot = {
      mimeType: 'image/png' as const,
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    };
    await render(
      <ChatFeed
        items={[
          {kind: 'you', id: 'p1', text: '', where: null, at: AT, images: [dot]},
          {
            kind: 'board',
            id: 'p2',
            text: 'The person commented on W1:',
            from: 'Workflow',
            at: AT,
            images: [dot, dot],
          },
        ]}
      />,
    );

    const mine = page.getByRole('article', {name: 'You at 14:07'});
    await expect
      .element(mine.getByRole('img', {name: 'Picture 1'}))
      .toBeVisible();
    const sent = page.getByRole('article', {name: /^Workflow/});
    await expect
      .element(sent.getByRole('img', {name: 'Picture 2'}))
      .toBeVisible();
  });

  it('shows your message with its time, and the fact it asked about, but never the page you were on', async () => {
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
          {
            kind: 'you',
            id: 'y2',
            text: 'Why is this a rule?',
            where: "the fact rule.no-xero on TUK-12's board",
            at: AT,
          },
        ]}
      />,
    );

    const [first, second] = page
      .getByRole('article', {name: 'You at 14:07'})
      .elements();
    expect(first!.textContent).toBe(
      'You14:07How does the board\npick a session?',
    );
    expect(second!.textContent).toBe('Yourule.no-xero14:07Why is this a rule?');
  });

  it('shows the agent’s words beside its coding agent’s logo, and what others said without one', async () => {
    await render(
      <ChatFeed
        agent="Antigravity"
        agentId="antigravity"
        items={[
          {kind: 'you', id: 'y1', text: 'Hi', where: null, at: AT},
          {kind: 'agent', id: 'g1', text: 'Hello', at: AT, streaming: false},
        ]}
      />,
    );

    expect(
      page
        .getByRole('article')
        .elements()
        .map(said => [
          said.getAttribute('aria-label'),
          said.querySelector('img')?.dataset['agent'] ?? null,
        ]),
    ).toEqual([
      ['You at 14:07', null],
      ['Antigravity at 14:07', 'antigravity'],
    ]);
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

  it('shows an agent’s Markdown as what it means, as it streams too, and yours as typed', async () => {
    const text = '| A | B |\n|---|---|\n| **x** | y |\n\n- One';
    await render(
      <ChatFeed
        items={[
          {kind: 'you', id: 'y1', text, where: null, at: AT},
          {kind: 'agent', id: 'g1', text, at: null, streaming: true},
        ]}
      />,
    );

    const said = page.getByRole('article', {name: 'Claude Code', exact: true});
    await expect.element(said.getByRole('table')).toBeVisible();
    await expect.element(said.getByRole('cell', {name: 'x'})).toBeVisible();
    await expect.element(said.getByRole('listitem')).toHaveTextContent('One');
    const yours = page.getByRole('article', {name: 'You at 14:07'});
    expect(yours.element().querySelector('p')?.textContent).toBe(text);
    await expect.element(yours.getByRole('table')).not.toBeInTheDocument();
  });

  it('copies what an agent said as its Markdown', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    const text = '> [!WARNING]\n> Back it **up** first.';
    await render(
      <ChatFeed
        items={[{kind: 'agent', id: 'g1', text, at: AT, streaming: false}]}
      />,
    );

    await page.getByRole('article').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Copy as Markdown'}).click();

    expect(writeText.mock.calls).toEqual([[text]]);
    writeText.mockRestore();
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

  it('shows what the workflow told the agent as from the workflow, in open text', async () => {
    await render(
      <ChatFeed
        items={[
          {
            kind: 'board',
            id: 'b1',
            text: 'W1 has come into "In progress".\n\nBuild it.',
            from: 'Workflow',
            at: AT,
          },
        ]}
      />,
    );

    const told = page.getByRole('article', {name: 'Workflow at 14:07'});
    await expect.element(told).toBeVisible();
    await expect.element(told.getByText('instructions')).toBeVisible();
    await expect
      .element(told.getByRole('img', {name: 'Workflow'}))
      .toHaveAttribute('data-kind', 'board');
    // Two paragraphs, as written.
    expect(
      [...told.element().querySelectorAll('p')].map(p => p.textContent),
    ).toEqual(['W1 has come into "In progress".', 'Build it.']);
    // Open text, not boxed as yours is.
    expect(told.element().className).not.toContain('flex-row-reverse');
  });

  it('names a work item’s agent by its work item, as another agent', async () => {
    await render(
      <ChatFeed
        workItem={1}
        items={[
          {
            kind: 'agent',
            id: 'g1',
            text: 'T1 passes.',
            at: AT,
            streaming: false,
          },
        ]}
      />,
    );

    const said = page.getByRole('article', {
      name: 'Claude Code on W1 at 14:07',
    });
    await expect.element(said).toBeVisible();
    await expect
      .element(said.getByRole('img', {name: 'Claude Code on W1'}))
      .toHaveAttribute('data-kind', 'other');
  });

  it('counts the lines an edit added and removed', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            {
              kind: 'tool',
              id: 't1',
              tool: 'edit',
              verb: 'Edited',
              target: 'board.ts',
              status: 'done',
              output: '',
              diff: {added: 12, removed: 3},
              at: AT,
            },
            {
              kind: 'tool',
              id: 't2',
              tool: 'read',
              verb: 'Read',
              target: 'line.ts',
              status: 'done',
              output: '',
              at: AT,
            },
          ),
        ]}
      />,
    );

    await expect
      .element(page.getByLabelText('12 lines added, 3 removed'))
      .toBeVisible();
    expect(railLine('board.ts')?.textContent).toBe('Editedboard.ts+12−3');
    expect(railLine('line.ts')?.textContent).toBe('Readline.ts');
  });

  it('marks the columns a move and a refused one went between with their colours', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            note('n1', 'quiet', 'Moved from Todo to In progress', {
              kind: 'move',
              from: {name: 'Todo', color: 'gray'},
              to: {name: 'In progress', color: 'amber'},
            }),
            note('n2', 'failed', 'Finish: Not passed yet: T2.', {
              kind: 'move',
              from: {name: 'Review', color: 'indigo'},
              to: {name: 'Done', color: null},
            }),
          ),
        ]}
      />,
    );

    expect(railLine('Todo')?.textContent).toBe('MovedTodoIn progress14:07');
    expect(marksBy('Todo')).toEqual(['gray', 'amber']);
    expect(railLine('Finish: Not passed yet: T2.')?.textContent).toBe(
      'ReviewDoneFinish: Not passed yet: T2.14:07',
    );
    // A column the event gave no colour has no mark.
    expect(marksBy('Review')).toEqual(['indigo']);
  });

  it('folds a check’s output under its line, open on demand', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            note('c1', 'failed', 'Check failed · pnpm test, exit 1', {
              kind: 'check',
              command: 'pnpm test',
              exitCode: 1,
              timedOut: false,
              output: '1 failed\n2 passed',
            }),
            note('c2', 'quiet', 'Check passed · pnpm lint', {
              kind: 'check',
              command: 'pnpm lint',
              exitCode: 0,
              timedOut: false,
              output: '',
            }),
          ),
        ]}
      />,
    );

    expect(railLine('pnpm test')?.textContent).toBe(
      'Check failedpnpm testexit 114:07',
    );
    expect(railLine('pnpm lint')?.textContent).toBe(
      'Check passedpnpm lint14:07',
    );
    await expect.element(page.getByText('1 failed')).not.toBeInTheDocument();
    // A check that printed nothing has nothing to open.
    expect(page.getByRole('button', {name: /pnpm lint/}).elements()).toEqual(
      [],
    );

    await page.getByRole('button', {name: /pnpm test/}).click();

    await expect.element(page.getByText('1 failed')).toBeVisible();
    await expect.element(page.getByText('2 passed')).toBeVisible();
  });

  it('reads a question answered in bold, with its answer after', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            note('q1', 'quiet', 'Q1 answered: Sign-in only', {
              kind: 'answered',
              number: 1,
              answer: 'Sign-in only',
            }),
          ),
        ]}
      />,
    );

    const said = page.getByText('Q1 answered →', {exact: true});
    await expect.element(said).toBeVisible();
    expect(getComputedStyle(said.element()).fontWeight).toBe('600');
    expect(railLine('Q1 answered →')?.textContent).toBe(
      'Q1 answered →Sign-in only14:07',
    );
  });

  it('says which test case its agent marked, and how', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            note('m1', 'quiet', 'Marked T1 ✓', {
              kind: 'marked',
              number: 1,
              passed: true,
              note: null,
            }),
            note('m2', 'quiet', 'Marked T3 ✗', {
              kind: 'marked',
              number: 3,
              passed: false,
              note: 'It threw.',
            }),
          ),
        ]}
      />,
    );

    expect(railLine('✓')?.textContent).toBe('Marked T1 ✓14:07');
    expect(railLine('✗')?.textContent).toBe('Marked T3 ✗It threw.14:07');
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

  it('says how a turn ended only when it was stopped: a plain end goes unsaid', async () => {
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
    ).toEqual(['Stopped1 tool call']);
  });

  it('makes calls to the same tool, one after another, one line with a count, opening to each', async () => {
    const tag = (id: string, status: 'done' | 'failed' | 'running') => ({
      kind: 'tool' as const,
      id,
      tool: 'other' as const,
      verb: '',
      target: 'tukod: add_tag',
      status,
      output: status === 'failed' ? 'No such tag.' : '',
      at: AT,
    });
    await render(
      <ChatFeed
        items={[
          activity(
            tag('t1', 'done'),
            tag('t2', 'failed'),
            tag('t3', 'done'),
            tag('t4', 'done'),
          ),
        ]}
      />,
    );

    // Those inside the closed run are there but hidden.
    const shown = () =>
      page
        .getByText('tukod: add_tag', {exact: true})
        .elements()
        .filter(line => line.checkVisibility());
    // The run, counting the three that worked, then the failure on its own.
    await expect.poll(() => shown().length).toBe(2);
    expect(shown()[0]!.parentElement!.textContent).toBe('tukod: add_tag3');
    await page.getByRole('button', {name: /^tukod: add_tag\s*3/}).click();

    await expect.poll(() => shown().length).toBe(5);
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
