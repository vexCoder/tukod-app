import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, callsTo, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

// The window as the design draws it: the page beside its properties.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

type Seeded = Awaited<ReturnType<typeof seedTask>> & {
  /** Build's session on the task. */
  build: string;
};

/**
 * TUK-1, Google auth, on its page: in progress, where the workflow told Build
 * to do its two work items and it is on the first, and then as `more` says.
 */
async function openTask(more?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const app = await renderAppAfter(async b => {
    const at = await seedTask(b);
    await addItem(b, at, 'Google OAuth client');
    await addItem(b, at, 'Callback route');
    await b.api.tasks.board.moveTask({taskId: at.taskId, to: 'In progress'});
    b.startItem(at.taskId, 1);
    seeded = {
      ...at,
      build: b.sessions.find(
        s => s.taskId === at.taskId && s.agentId === at.buildId,
      )!.id,
    };
    await more?.(b, seeded);
    return `/projects/${at.projectId}/tasks/${at.taskId}`;
  });
  await expect.element(thread()).toBeVisible();
  return {...app, ...seeded};
}

const activity = () => page.getByRole('region', {name: 'Activity'});
const thread = () => page.getByRole('log', {name: 'Thread'});
const composer = () => page.getByRole('textbox', {name: 'Message'});
const property = (name: string) =>
  page
    .getByRole('complementary', {name: 'Properties'})
    .getByRole('region', {name});

/** The line on the rail that holds `text`, from its icon to its time. */
const railLine = (text: string) =>
  thread().getByText(text, {exact: true}).element().closest('.min-h-22');

/** The colours of the column marks on the line that holds `text`, in order. */
const marksBy = (text: string) =>
  [...(railLine(text)?.querySelectorAll('[data-color]') ?? [])].map(mark =>
    mark.getAttribute('data-color'),
  );

/** A time as the page shows it: `14:09`. */
const hhmm = (at: Date) =>
  `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;

/** What each line of what the workflow sent says, in order. */
const sends = () =>
  thread()
    .getByRole('button', {name: /^Workflow → /})
    .elements()
    .map(line => line.textContent);

function says(b: FakeBackend, sessionId: string, text: string) {
  b.agentDoes(sessionId, {type: 'message', text});
}

describe('a task’s activity', () => {
  it('says nothing happened yet on a new task', async () => {
    await renderAppAfter(async b => {
      const {projectId, taskId} = await seedTask(b);
      return `/projects/${projectId}/tasks/${taskId}`;
    });

    await expect
      .element(
        thread().getByText(
          'Nothing yet: what its agents do shows here once one starts on it.',
        ),
      )
      .toBeVisible();
  });

  it('shows your move with its columns’ colours, what the workflow sent once, the work item Build started and what it said', async () => {
    await openTask((b, {build}) =>
      says(b, build, 'The client builds the consent URL.'),
    );

    await expect
      .element(thread().getByText('You moved it', {exact: true}))
      .toBeVisible();
    expect(marksBy('You moved it')).toEqual(['gray', 'amber']);
    expect(railLine('Build started')?.textContent).toMatch(
      /^Build startedW1Google OAuth client\d\d:\d\d$/,
    );
    expect(sends()).toEqual(['Workflow → BuildDo the work items of TUK-1.']);
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Build · Claude Code at /})
          .getByText('The client builds the consent URL.'),
      )
      .toBeVisible();
    expect(
      thread()
        .getByRole('article', {name: /^You at /})
        .elements(),
    ).toEqual([]);
  });

  it('says each work item it is done with, opening to what it did, and which it started next, without another Send', async () => {
    const {backend, taskId} = await openTask();

    backend.finishItem(taskId, 1, 'The client refreshes its own tokens.');
    backend.startItem(taskId, 2);

    await expect.element(thread().getByText('Done with')).toBeVisible();
    expect(railLine('Done with')?.textContent).toMatch(
      /^Done withW1Google OAuth client\d\d:\d\d$/,
    );
    await expect
      .poll(() =>
        thread()
          .getByText('Build started', {exact: true})
          .elements()
          .map(e => e.parentElement?.textContent),
      )
      .toEqual([
        'Build startedW2Callback route',
        'Build startedW1Google OAuth client',
      ]);
    expect(sends()).toEqual(['Workflow → BuildDo the work items of TUK-1.']);
    await thread()
      .getByRole('button', {name: /^Done with/})
      .click();
    await expect
      .element(thread().getByText('The client refreshes its own tokens.'))
      .toBeVisible();
  });

  it('says why a move was refused', async () => {
    await openTask(async (b, {taskId, column}) => {
      b.refusals.set(column.done, 'Not passed yet: T2 (failed).');
      await b.api.tasks.board.moveTask({taskId, to: 'Done'});
    });

    await expect
      .element(thread().getByText('Move to Done refused', {exact: true}))
      .toBeVisible();
    expect(railLine('Move to Done refused')?.textContent).toMatch(
      /^Move to Done refused· Not passed yet: T2 \(failed\)\.\d\d:\d\d$/,
    );
  });

  it('shows each named agent’s work under its own name', async () => {
    await openTask(async (b, {taskId, projectId, build}) => {
      const board = (await b.api.tasks.board.getBoard({projectId}))!;
      await b.api.workflows.agents.addAgent({
        workflowId: board.workflow.id,
        name: 'Reviewer',
      });
      says(b, build, 'The settings screen is built.');
      says(
        b,
        b.addAgentSession(taskId, 'Reviewer').id,
        'The review found nothing to fix.',
      );
    });

    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Build · Claude Code at /})
          .getByText('The settings screen is built.'),
      )
      .toBeVisible();
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Reviewer · Claude Code at /})
          .getByText('The review found nothing to fix.'),
      )
      .toBeVisible();
  });

  it('shows what its agent changed and marked: an edit’s line counts, and each mark', async () => {
    await openTask((b, {build}) => {
      b.agentDoes(build, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'completed',
          locations: [{path: 'W:\\worktrees\\TUK-1\\google-client.ts'}],
          content: [
            {
              type: 'diff',
              path: 'W:\\worktrees\\TUK-1\\google-client.ts',
              oldText: 'log(token);\nreturn token;\n',
              newText: 'return token;\n',
            },
          ],
        },
      });
      b.agentDoes(build, {
        type: 'event',
        event: 'test_marked',
        data: {number: 1, status: 'passed', note: null},
      });
      b.agentDoes(build, {
        type: 'event',
        event: 'test_marked',
        data: {number: 2, status: 'failed', note: 'The token shows in a log.'},
      });
    });

    await expect
      .element(thread().getByLabelText('0 lines added, 1 removed'))
      .toBeVisible();
    expect(railLine('✓')?.textContent).toMatch(/^Marked T1 ✓\d\d:\d\d$/);
    expect(railLine('✗')?.textContent).toMatch(
      /^Marked T2 ✗The token shows in a log\.\d\d:\d\d$/,
    );
  });

  it('shows the changes you asked for, by work item, as yours', async () => {
    await openTask(async (b, {taskId}) => {
      b.finishItem(taskId, 1);
      b.startItem(taskId, 2);
      await b.api.tasks.board.requestChanges({
        taskId,
        items: [{number: 1, text: 'Keep the token out of the logs.'}],
      });
    });

    const asked = thread().getByRole('article', {name: /^You at /});
    await expect.element(asked.getByText('asked for changes')).toBeVisible();
    await expect
      .element(asked.getByText('W1: Keep the token out of the logs.'))
      .toBeVisible();
  });

  it('keeps what you read where it is as more comes on top, and says how much is new, to go up to it', async () => {
    const {backend, build, taskId} = await openTask((b, {taskId: id}) => {
      for (let n = 1; n <= 20; n += 1) {
        b.taskSays(id, 'comment', {text: `Comment ${n}, which says a bit.`});
      }
    });
    const main = page.getByRole('main').element() as HTMLElement;
    const read = thread().getByText('Comment 8, which says a bit.');
    const top = (of: Element) => of.getBoundingClientRect().top;
    const news = activity().getByRole('button', {name: /^\d+ new$/});
    await expect.element(read).toBeInTheDocument();
    // It opens at the top of the page, not at what is newest or oldest.
    expect(main.scrollTop).toBe(0);

    const settled = () => new Promise(resolve => setTimeout(resolve, 300));
    // What was just drawn slides in.
    await settled();
    main.scrollTop += top(read.element()) - 400;
    await expect.poll(() => Math.round(top(read.element()))).toBe(400);
    expect(news.elements()).toEqual([]);
    // The page has heard of the scroll.
    await settled();

    backend.taskSays(taskId, 'comment', {text: 'Comment 21, on top.'});
    says(backend, build, 'An answer to it.');

    await expect.element(news).toHaveTextContent('2 new');
    await expect
      .element(thread().getByText('An answer to it.'))
      .toBeInTheDocument();
    // To the pixel the page can scroll to.
    expect(Math.abs(top(read.element()) - 400)).toBeLessThan(1.5);

    await news.click();

    await expect
      .poll(() => {
        const at = top(thread().getByText('Comment 21, on top.').element());
        return at > 48 && at < 900;
      })
      .toBe(true);
    await expect.element(news).not.toBeInTheDocument();
  });

  it('says nothing is new while the newest shows', async () => {
    const {backend, taskId} = await openTask();
    const main = page.getByRole('main').element() as HTMLElement;

    backend.taskSays(taskId, 'comment', {text: 'Look at this.'});

    await expect.element(thread().getByText('Look at this.')).toBeVisible();
    expect(main.scrollTop).toBe(0);
    expect(activity().getByRole('button', {name: /new$/}).elements()).toEqual(
      [],
    );
  });
});

describe('searching a task’s activity', () => {
  const words = () =>
    activity().getByRole('textbox', {name: 'Search the activity'});
  const search = () => activity().getByRole('search');
  const find = () => userEvent.keyboard('{Control>}f{/Control}');
  /** What the search is on, as it is marked on the page. */
  const on = () =>
    [...(CSS.highlights.get('search-current') ?? [])].map(range =>
      (range as Range).startContainer.parentElement!.textContent.trim(),
    );
  const inView = (text: string) => {
    const main = page.getByRole('main').element().getBoundingClientRect();
    const at = thread().getByText(text).element().getBoundingClientRect();
    return at.top > main.top + 52 && at.bottom < main.bottom;
  };

  /** Build ran three commands, whose outputs only a fold's own fold shows, long ago. */
  const withWork = (b: FakeBackend, {build, taskId}: Seeded) => {
    for (let n = 1; n <= 3; n += 1) {
      for (const [event, data] of [
        [
          'tool_call',
          {title: `pnpm t${n}`, kind: 'execute', rawInput: {command: `t${n}`}},
        ],
        [
          'tool_update',
          {
            status: 'completed',
            reading: {
              command: `pnpm t${n}`,
              description: `Run tests ${n}`,
              output: `refreshes an expired token, ${n}`,
            },
          },
        ],
      ] as const) {
        b.agentDoes(build, {
          type: 'event',
          event,
          data: {toolCallId: `c${n}`, ...data},
        });
      }
    }
    for (let n = 1; n <= 15; n += 1) {
      b.taskSays(taskId, 'comment', {text: `Comment ${n}`});
    }
    b.taskSays(taskId, 'comment', {text: 'Is the token kept?'});
  };

  it('finds what is said and what no one opened, opens it while it is on it, and folds it again', async () => {
    await openTask(withWork);
    await expect
      .element(thread().getByText('Is the token kept?'))
      .toBeInTheDocument();
    expect(thread().getByText('Run tests 2').elements()).toEqual([]);

    await find();
    await expect.element(words()).toHaveFocus();
    await userEvent.keyboard('TOKEN');

    await expect.element(search()).toHaveTextContent('1 of 4');
    await expect.poll(on).toEqual(['Is the token kept?']);
    expect(thread().getByText('Run tests 2').elements()).toEqual([]);

    await userEvent.keyboard('{Enter}{Enter}');

    await expect.element(search()).toHaveTextContent('3 of 4');
    await expect.poll(on).toEqual(['refreshes an expired token, 2']);
    await expect.poll(() => inView('refreshes an expired token, 2')).toBe(true);
    // Only the call it is in is open, once the one before has folded.
    await expect
      .element(thread().getByText('refreshes an expired token, 1'))
      .not.toBeInTheDocument();
    // The search stays in view that far down.
    expect(
      search().element().getBoundingClientRect().top -
        page.getByRole('main').element().getBoundingClientRect().top,
    ).toBe(14);

    await userEvent.keyboard('{Shift>}{Enter}{Enter}{/Shift}');

    await expect.poll(on).toEqual(['Is the token kept?']);
    await expect.poll(() => inView('Is the token kept?')).toBe(true);
    await expect
      .element(thread().getByText('Run tests 2'))
      .not.toBeInTheDocument();
  });

  it('goes round from the last to the first, says when nothing is found, and closes with Esc', async () => {
    await openTask(withWork);
    await find();
    await words().fill('token');
    await expect.element(search()).toHaveTextContent('1 of 4');

    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await expect.element(search()).toHaveTextContent('4 of 4');
    await userEvent.keyboard('{Enter}');
    await expect.element(search()).toHaveTextContent('1 of 4');

    await words().fill('nothing says this');
    await expect.element(search()).toHaveTextContent('No matches');
    expect(on()).toEqual([]);

    await userEvent.keyboard('{Escape}');
    await expect.element(search()).not.toBeInTheDocument();
  });

  it('stays on its match as more comes on top', async () => {
    const {backend, taskId} = await openTask(withWork);
    await find();
    await words().fill('token');
    await expect.element(search()).toHaveTextContent('1 of 4');

    backend.taskSays(taskId, 'comment', {text: 'Another token.'});

    await expect.element(search()).toHaveTextContent('2 of 5');
    expect(on()).toEqual(['Is the token kept?']);
  });

  it('is what Ctrl+F opens beside the chat, unless the chat was last clicked or typed in', async () => {
    await openTask(withWork);
    const dock = page.getByRole('complementary', {name: 'Chat'});
    await page.getByRole('button', {name: 'Chat'}).click();
    await expect
      .element(dock.getByRole('textbox', {name: 'Message'}))
      .toBeVisible();

    await find();
    await expect.element(search()).toBeVisible();
    expect(dock.getByRole('search').elements()).toEqual([]);

    await dock.getByRole('textbox', {name: 'Message'}).click();
    await find();
    await expect.element(dock.getByRole('search')).toBeVisible();
  });
});

describe('commenting on a task', () => {
  it('says who will answer, shows it as yours, and never moves the task', async () => {
    const {backend, taskId, column} = await openTask();
    await expect
      .element(composer())
      .toHaveAttribute(
        'placeholder',
        'Leave a comment: Build will answer. @name another agent to ask them…',
      );

    await composer().fill('Drop the debug line that prints the token.');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(
        thread()
          .getByRole('article', {name: /^You at /})
          .getByText('Drop the debug line that prints the token.'),
      )
      .toBeVisible();
    await expect.element(composer()).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {taskId, text: 'Drop the debug line that prints the token.'},
    ]);
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
    expect(backend.tasks[0]!.columnId).toBe(column.doing);
    expect(backend.workItems.map(i => i.status)).toEqual(['active', 'todo']);
  });

  it('says the last agent told something will answer, in any column', async () => {
    const {backend, taskId, column} = await openTask(
      async (b, {taskId: task, projectId}) => {
        const board = (await b.api.tasks.board.getBoard({projectId}))!;
        await b.api.workflows.agents.addAgent({
          workflowId: board.workflow.id,
          name: 'Reviewer',
        });
        b.workflowSent(task, 'n1', 'Review it.', {agentName: 'Reviewer'});
      },
    );
    const REVIEWER =
      'Leave a comment: Reviewer will answer. @name another agent to ask them…';
    await expect.element(composer()).toHaveAttribute('placeholder', REVIEWER);

    backend.changeTask(taskId, {columnId: column.review});

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusReview· Idle');
    await expect.element(composer()).toHaveAttribute('placeholder', REVIEWER);
  });

  it('shows the answer under your comment, which isn’t repeated as it was passed on', async () => {
    const {backend, taskId, build} = await openTask();

    await composer().fill('Why a new table?');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(thread().getByRole('article', {name: /^You at /}))
      .toBeVisible();
    backend.workflowSent(
      taskId,
      null,
      'The person commented on TUK-1: Why a new table?',
      {event: 'comment_added'},
    );
    says(backend, build, 'It holds the tokens.');

    await expect
      .element(thread().getByText('It holds the tokens.'))
      .toBeVisible();
    expect(
      thread()
        .getByText(/Why a new table\?/)
        .elements(),
    ).toHaveLength(1);
    expect(sends()).toEqual(['Workflow → BuildDo the work items of TUK-1.']);
  });

  it('says why a comment was refused, keeping what was typed', async () => {
    const {backend} = await openTask();
    backend.api.tasks.board.commentOnTask = async () => {
      throw new Error('The database is locked.');
    };

    await composer().fill('Hello?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent('The database is locked.');
    await expect.element(composer()).toHaveValue('Hello?');
  });

  it('interrupts the agent it is for, whose turn is stopped from its row, not the comment box', async () => {
    const {backend, taskId} = await openTask((b, {build: session}) => {
      b.agentHolds(session);
      void b.api.sessions.sendMessage({sessionId: session, text: 'Go on.'});
    });
    await expect
      .element(page.getByText('Enter interrupts Build and sends it'))
      .toBeVisible();
    expect(activity().getByRole('button', {name: /^Stop/}).elements()).toEqual(
      [],
    );

    await property('Agents').getByRole('button', {name: 'Stop Build'}).click();

    await expect
      .element(thread().getByText('Build was stopped.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.stopAgent')).toEqual([
      {taskId, agentId: expect.any(String)},
    ]);
    await expect
      .element(page.getByText('Enter to send · Shift+Enter for a new line'))
      .toBeVisible();
  });
});

describe('what its agent asks', () => {
  it('answers what its agent asks to run', async () => {
    const {backend, build} = await openTask((b, {build: session}) => {
      b.setStatus(session, 'working');
      b.agentDoes(session, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
    });
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Waiting');

    await thread().getByRole('button', {name: 'Allow'}).click();

    await expect.element(thread().getByText('Allowed')).toBeVisible();
    expect(callsTo(backend, 'sessions.answerPermission')).toEqual([
      {sessionId: build, toolCallId: 't9', decision: 'allow'},
    ]);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Working');
  });

  it('answers the question its agent stopped at, and the agent goes on', async () => {
    const {backend, taskId, build} = await openTask(
      (b, {taskId: task, build: session}) => {
        says(b, session, 'The client is in.');
        b.agentAsks(session, task, {
          text: 'Which scopes do we ask for?',
          options: [
            {
              label: 'openid email profile',
              description: 'Sign-in only: the least we need.',
            },
            {label: '…plus calendar.readonly'},
          ],
        });
      },
    );
    const question = thread().getByRole('form', {
      name: 'Q1 Which scopes do we ask for?',
    });
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Waiting');
    await expect
      .element(
        question.getByText(
          'Build stopped here and goes on once you answer. A comment talks it over first.',
        ),
      )
      .toBeVisible();
    // It is up to answer, so not a line too.
    expect(
      thread()
        .getByText(/^Asked/)
        .elements(),
    ).toEqual([]);

    backend.agentWill(build, {type: 'message', text: 'Asking for those.'});
    await question.getByRole('button', {name: /openid email profile/}).click();

    await expect.element(question).not.toBeInTheDocument();
    await expect.element(thread().getByText('Asking for those.')).toBeVisible();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId, number: 1, answer: {options: [0]}},
    ]);
    // Worked, asked, answered, carried on: the newest on top.
    const asked = thread().getByText('Asked', {exact: true}).element();
    expect(asked.parentElement!.textContent).toBe(
      'AskedQ1Which scopes do we ask for?openid email profile',
    );
    const words = thread().element().textContent;
    expect(words.indexOf('Asking for those.')).toBeLessThan(
      words.indexOf('The client is in.'),
    );
  });
});

describe('a task whose agent’s conversation the workflow ended', () => {
  const build = () => property('Agents').getByRole('listitem', {name: 'Build'});

  it('says so under the old conversation, says beside the agent when, until the next Send', async () => {
    const {backend, taskId} = await openTask((b, seeded) => {
      says(b, seeded.build, 'Fix the redirect.');
      b.clearSession(seeded.taskId);
    });
    const clearedAt = backend.events.find(
      e => e.type === 'session_cleared',
    )!.createdAt;

    await expect
      .element(thread().getByText("Workflow ended Build's conversation"))
      .toBeVisible();
    expect(railLine("Workflow ended Build's conversation")?.textContent).toBe(
      `Workflow ended Build's conversationthe next message to it starts a new one${hhmm(clearedAt)}`,
    );
    await expect.element(thread().getByText('Fix the redirect.')).toBeVisible();
    await expect
      .element(build())
      .toHaveTextContent(
        `Buildstopped · its conversation ended at ${hhmm(clearedAt)}`,
      );

    backend.workflowSent(taskId, 'n1', 'Review it again.');

    await expect.element(build()).toHaveTextContent('Buildstopped');
    await expect
      .poll(sends)
      .toEqual([
        'Workflow → BuildReview it again.new conversation',
        'Workflow → BuildDo the work items of TUK-1.',
      ]);
  });
});
