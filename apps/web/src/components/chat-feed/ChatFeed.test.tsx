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
  tone: Extract<ActivityItem, {kind: 'note'}>['tone'],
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
              icon: 'change',
              words: {verb: 'Edited', target: 'board.ts', code: true},
              status: 'done',
              diff: {added: 12, removed: 3},
              at: AT,
            },
            {
              kind: 'tool',
              id: 't2',
              tool: 'read',
              icon: 'file',
              words: {
                verb: 'Read',
                target: 'line.ts',
                code: true,
                about: 'lines 4–9',
              },
              status: 'done',
              at: AT,
            },
          ),
        ]}
      />,
    );

    await expect
      .element(page.getByLabelText('12 lines added, 3 removed'))
      .toBeVisible();
    expect(railLine('board.ts')?.textContent).toBe('Editedboard.ts+12−314:07');
    expect(railLine('line.ts')?.textContent).toBe('Readline.tslines 4–914:07');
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

  const question = (number: number, text: string, answer: string | null) =>
    note(
      `q${number}`,
      answer === null ? 'needs-you' : 'quiet',
      `Asked Q${number}: ${text}`,
      {kind: 'asked', taskId: 't1', number, question: text, answer},
    );

  it('reads a question answered as one line, its answer in bold after it', async () => {
    await render(
      <ChatFeed
        items={[activity(question(1, 'Which pages?', 'Sign-in only'))]}
      />,
    );

    const said = page.getByText('Sign-in only', {exact: true});
    await expect.element(said).toBeVisible();
    expect(getComputedStyle(said.element()).fontWeight).toBe('600');
    expect(railLine('Which pages?')?.textContent).toBe(
      'AskedQ1Which pages?Sign-in only14:07',
    );
  });

  it('says questions asked in a row in one line, which opens to each', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            question(1, 'Which pages?', 'Sign-in only'),
            question(2, 'Which name?', null),
          ),
        ]}
      />,
    );

    const line = page.getByRole('button', {name: /Asked 2 questions/});
    await expect.element(line).toBeVisible();
    await expect
      .element(page.getByText('Asked Q2: Which name?'))
      .not.toBeInTheDocument();

    await line.click();

    await expect.element(page.getByText('Asked Q2: Which name?')).toBeVisible();
    await expect.element(page.getByText('Sign-in only')).toBeVisible();
  });

  it('shows the answers a message told, not the words its agent read', async () => {
    await render(
      <ChatFeed
        items={[
          {
            kind: 'you',
            id: 'm1',
            text: 'Your questions on TUK-12. The person: …',
            where: null,
            at: AT,
            answers: [
              {question: 'Which pages?', answer: 'Sign-in only'},
              {question: 'Which name?', answer: 'users'},
            ],
          },
        ]}
      />,
    );

    await expect.element(page.getByText('Answered 2 questions')).toBeVisible();
    await expect
      .element(page.getByRole('definition').nth(1))
      .toHaveTextContent('users');
    await expect
      .element(page.getByText('Your questions on'))
      .not.toBeInTheDocument();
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
      icon: 'command',
      words: {verb: 'Ran', target, code: true},
      status,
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
            icon: 'command',
            words: {verb: 'Ran', target: 'pnpm test', code: true},
            status: 'failed',
            opens: {
              kind: 'command',
              command: 'pnpm test',
              output: '1 failed\n2 passed',
              json: false,
            },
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
    expect(lineWith('pnpm two')).toBe('You said nopnpm two14:07');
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

  /** A command, done unless told: three seconds each, one after another. */
  const command = (
    n: number,
    more: Partial<Extract<ActivityItem, {kind: 'tool'}>> = {},
  ): ActivityItem => ({
    kind: 'tool',
    id: `c${n}`,
    tool: 'execute',
    icon: 'command',
    words: {verb: 'Ran', target: `cmd ${n}`, code: true},
    says: `Step ${n}`,
    status: 'done',
    opens: {
      kind: 'command',
      command: `cmd ${n}\n--all`,
      output: `out ${n}`,
      json: false,
    },
    at: new Date(AT.getTime() + n * 3_000),
    endedAt: new Date(AT.getTime() + (n + 1) * 3_000),
    ...more,
  });

  it('folds three calls in a row into one line, opening to each, and each to its whole command and output', async () => {
    await render(
      <ChatFeed items={[activity(command(0), command(1), command(2))]} />,
    );

    const fold = page.getByRole('button', {name: /^Ran 3 commands · 9s/});
    await expect.element(fold).toBeVisible();
    await expect.element(page.getByText('Step 1')).not.toBeInTheDocument();
    await fold.click();

    const step = page.getByRole('button', {name: /Step 1/});
    await expect.element(step).toHaveTextContent('Step 1cmd 1');
    await step.click();
    await expect
      .poll(() =>
        page
          .getByRole('figure')
          .elements()
          .map(block => [
            block.querySelector('figcaption')!.textContent,
            [...block.querySelectorAll('pre code > *')].map(
              line => line.textContent,
            ),
          ]),
      )
      .toEqual([
        ['command', ['cmd 1', '--all']],
        ['output', ['out 1']],
      ]);
  });

  it('keeps one that failed out of the fold, in the open', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            command(0),
            command(1),
            command(2, {status: 'failed', says: 'Compare with dev'}),
            command(3),
          ),
        ]}
      />,
    );

    await expect
      .element(page.getByRole('button', {name: /^Ran 3 commands/}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: /Compare with dev/}))
      .toHaveTextContent('Compare with devcmd 2');
    await expect.element(page.getByRole('img', {name: 'failed'})).toBeVisible();
  });

  it('is one line while calls run too, with what the newest does', async () => {
    await render(
      <ChatFeed
        items={[
          activity(
            command(0),
            command(1),
            command(2, {status: 'running', endedAt: undefined}),
          ),
        ]}
      />,
    );

    await expect
      .element(page.getByRole('button', {name: /Running 3 commands/}))
      .toHaveTextContent('Running 3 commands· Step 2');
  });

  it('says one of tukod’s own tools again and again in words, once', async () => {
    const tags = Array.from({length: 14}, (_, n): ActivityItem => ({
      kind: 'tool',
      id: `t${n}`,
      tool: 'other',
      icon: 'add',
      words: {verb: 'Added tag', target: `n${n}`},
      own: 'add_tag',
      status: 'done',
      at: AT,
    }));
    await render(<ChatFeed items={[activity(...tags)]} />);

    await page.getByRole('button', {name: /^Added 14 tags/}).click();

    await expect.element(page.getByText('n13')).toBeVisible();
  });

  it('reads what another tool gave as Markdown', async () => {
    await render(
      <ChatFeed
        items={[
          activity({
            kind: 'tool',
            id: 't1',
            tool: 'other',
            icon: 'see',
            words: {verb: 'Read the list of tasks'},
            own: 'list_tasks',
            status: 'done',
            opens: {kind: 'markdown', text: '- TUK-1: Google auth'},
            at: AT,
          }),
        ]}
      />,
    );

    await page.getByRole('button', {name: /Read the list of tasks/}).click();

    await expect
      .element(page.getByRole('listitem'))
      .toHaveTextContent('TUK-1: Google auth');
  });

  it('opens a file, a change and JSON each as what it is', async () => {
    const opening = (
      name: string,
      opens: Extract<ActivityItem, {kind: 'tool'}>['opens'],
    ): FeedItem => ({
      kind: 'activity',
      id: `of-${name}`,
      items: [
        {
          kind: 'tool',
          id: name,
          tool: 'read',
          icon: 'file',
          words: {verb: 'Read', target: name, code: true},
          status: 'done',
          at: AT,
          ...(opens && {opens}),
        },
      ],
    });
    await render(
      <ChatFeed
        items={[
          opening('a file', {
            kind: 'file',
            path: 'src/a.ts',
            text: 'let a;',
            from: 12,
          }),
          opening('a change', {
            kind: 'changes',
            files: [
              {
                path: 'src/b.ts',
                lines: [
                  {kind: 'remove', text: 'let b;'},
                  {kind: 'add', text: 'let c;'},
                ],
              },
            ],
          }),
          opening('an answer', {kind: 'json', text: '{\n  "id": 1\n}'}),
          opening('nothing', undefined),
        ]}
      />,
    );
    for (const name of ['a file', 'a change', 'an answer']) {
      await page.getByRole('button', {name: new RegExp(name)}).click();
    }

    // What says all it did has nothing to open.
    await expect
      .element(page.getByRole('button', {name: /nothing/}))
      .not.toBeInTheDocument();
    const [file, change, json] = page.getByRole('figure').elements();
    expect(file!.querySelector('figcaption')!.textContent).toBe('src/a.ts');
    expect(
      file!
        .querySelector('[data-line-number]')
        ?.getAttribute('data-line-number'),
    ).toBe('12');
    expect(
      [...change!.querySelectorAll('[data-kind]')].map(line => [
        line.getAttribute('data-kind'),
        line.textContent,
      ]),
    ).toEqual([
      ['remove', '−let b;'],
      ['add', '+let c;'],
    ]);
    expect(json!.querySelector('figcaption')!.textContent).toBe('json');
  });

  it('says the person said no to a call, in place of how it went', async () => {
    await render(
      <ChatFeed
        items={[
          activity({
            kind: 'tool',
            id: 't1',
            tool: 'execute',
            icon: 'no',
            words: {verb: 'Ran', target: 'rm -r dist', code: true},
            says: 'Delete the old build',
            status: 'failed',
            refused: true,
            at: AT,
          }),
        ]}
      />,
    );

    expect(railLine('Delete the old build')?.textContent).toBe(
      'You said noDelete the old buildrm -r dist14:07',
    );
    await expect
      .element(page.getByRole('img', {name: 'failed'}))
      .not.toBeInTheDocument();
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
