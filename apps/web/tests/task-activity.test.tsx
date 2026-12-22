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
 * TUK-1, Google auth, on its page: in progress, with Build doing the first
 * of its two work items, and then as `more` says.
 */
async function openTask(more?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const app = await renderAppAfter(async b => {
    const at = await seedTask(b);
    await addItem(b, at, 'Google OAuth client');
    await addItem(b, at, 'Callback route');
    await b.api.tasks.board.moveTask({taskId: at.taskId, to: 'In progress'});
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

  it('shows your move with its columns’ colours, the work item it started, what the workflow sent and what Build said', async () => {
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
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Workflow at /})
          .getByText('Do W1, "Google OAuth client".'),
      )
      .toBeVisible();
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

  it('says each work item it is done with, and which it started next', async () => {
    const {backend, taskId} = await openTask();

    backend.finishItem(taskId, 1);
    backend.startItem(taskId, 2);

    await expect.element(thread().getByText('Done with')).toBeVisible();
    expect(railLine('Done with')?.textContent).toMatch(
      /^Done withW1Google OAuth client\d\d:\d\d$/,
    );
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Workflow at /})
          .last(),
      )
      .toMatchTextContent(/Do W2, "Callback route"\.$/);
  });

  it('says why a move was refused', async () => {
    await openTask(async (b, {taskId, column}) => {
      b.refusals.set(column.done, 'Not passed yet: T2 (failed).');
      await b.api.tasks.board.moveTask({taskId, to: 'Done'});
    });

    await expect
      .element(
        thread().getByText(
          'Move to Done refused: Not passed yet: T2 (failed).',
          {exact: true},
        ),
      )
      .toBeVisible();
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

  it('follows what comes in only once you are at the bottom of the page', async () => {
    const {backend, build} = await openTask((b, {build: session}) => {
      for (let step = 1; step <= 30; step += 1) {
        says(b, session, `Step ${step} is done.`);
      }
    });
    const main = page.getByRole('main').element() as HTMLElement;
    const fromBottom = () =>
      main.scrollHeight - main.scrollTop - main.clientHeight;
    await expect
      .element(thread().getByText('Step 30 is done.'))
      .toBeInTheDocument();
    expect(main.scrollTop).toBe(0);

    // At the top, it stays put.
    says(backend, build, 'Step 31 is done.');
    await expect
      .element(thread().getByText('Step 31 is done.'))
      .toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(main.scrollTop).toBe(0);

    // At the bottom, it follows.
    main.scrollTop = main.scrollHeight;
    await expect.poll(fromBottom).toBeLessThan(24);
    await new Promise(resolve => setTimeout(resolve, 100));
    says(backend, build, 'Step 32 is done.');
    await expect
      .element(thread().getByText('Step 32 is done.'))
      .toBeInTheDocument();
    await expect.poll(fromBottom).toBeLessThan(24);
  });
});

describe('commenting on a task', () => {
  it('says who reads it, shows it as yours, and never moves the task', async () => {
    const {backend, taskId, column} = await openTask();
    await expect
      .element(composer())
      .toHaveAttribute(
        'placeholder',
        'Leave a comment for Build, or @name another agent…',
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

  it('says no agent reads it in a column without one, and how to ask one', async () => {
    await openTask((b, {column}) => {
      b.columns.find(c => c.id === column.doing)!.agentId = null;
    });

    await expect
      .element(composer())
      .toHaveAttribute(
        'placeholder',
        'Leave a comment… No agent reads it here: @name one to ask it',
      );
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Nothing runs now');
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

  it('stops the turn its agent is on', async () => {
    const {backend, build} = await openTask((b, {build: session}) => {
      b.agentHolds(session);
      void b.api.sessions.sendMessage({sessionId: session, text: 'Go on.'});
    });
    await expect
      .element(activity().getByText('working', {exact: true}))
      .toBeVisible();
    await expect
      .element(page.getByText('it goes in at once; the workflow passes it on'))
      .toBeVisible();

    await page.getByRole('button', {name: 'Stop'}).click();

    await expect.element(thread().getByText('Stopped')).toBeVisible();
    expect(callsTo(backend, 'sessions.stopSession')).toEqual([
      {sessionId: build},
    ]);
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
      .toHaveTextContent(
        'StatusIn progress· Waits for your OKComments here go to Build',
      );

    await thread().getByRole('button', {name: 'Allow'}).click();

    await expect.element(thread().getByText('Allowed')).toBeVisible();
    expect(callsTo(backend, 'sessions.answerPermission')).toEqual([
      {sessionId: build, toolCallId: 't9', decision: 'allow'},
    ]);
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Build is doing W1Comments here go to Build',
      );
  });

  it('answers the question its agent asked, and the agent hears it', async () => {
    const {backend, taskId} = await openTask((b, {taskId: task, build}) => {
      const options = [
        {
          label: 'openid email profile',
          description: 'Sign-in only: the least we need.',
        },
        {
          label: '…plus calendar.readonly',
          description: 'For the calendar sync planned in TUK-15.',
        },
      ];
      b.questions.push({
        id: 'question-1',
        taskId: task,
        number: 1,
        text: 'Which scopes do we ask for?',
        options,
        multiple: false,
        chosenOptions: [],
        customAnswer: null,
        answeredAt: null,
        workItemId: b.workItems[0]!.id,
        sessionId: build,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      b.agentDoes(build, {
        type: 'event',
        event: 'question_asked',
        data: {
          number: 1,
          text: 'Which scopes do we ask for?',
          options,
          multiple: false,
        },
      });
    });
    const question = page.getByRole('form', {
      name: 'Q1 Which scopes do we ask for?',
    });
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Waits for your answerComments here go to Build',
      );
    await expect
      .element(question.getByText('The answer goes to Claude Code on W1'))
      .toBeVisible();

    await question.getByRole('radio', {name: /openid email profile/}).click();
    await question.getByRole('button', {name: 'Answer'}).click();

    await expect.element(question).not.toBeInTheDocument();
    await expect.element(thread().getByText('Q1 answered →')).toBeVisible();
    await expect
      .element(thread().getByText('openid email profile', {exact: true}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId, number: 1, answer: {options: [0]}},
    ]);
  });
});

describe('a task whose agent’s session the workflow cleared', () => {
  const build = () => property('Agents').getByRole('listitem', {name: 'Build'});

  it('says so under the old conversation, shows no conversation until the next Send, then a new one', async () => {
    const {backend, taskId} = await openTask((b, seeded) => {
      says(b, seeded.build, 'Fix the redirect.');
      b.clearSession(seeded.taskId);
    });
    const clearedAt = backend.events.find(
      e => e.type === 'session_cleared',
    )!.createdAt;

    await expect
      .element(thread().getByText("Workflow cleared Build's session"))
      .toBeVisible();
    expect(railLine("Workflow cleared Build's session")?.textContent).toBe(
      `Workflow cleared Build's sessionthe next Send to it starts a new conversation${hhmm(clearedAt)}`,
    );
    await expect.element(thread().getByText('Fix the redirect.')).toBeVisible();
    await expect
      .element(build())
      .toHaveTextContent(
        `Buildno conversation · cleared at ${hhmm(clearedAt)}`,
      );

    const fresh = backend.workflowSent(taskId, 'n1', 'Review it again.');

    await expect
      .element(build())
      .toHaveTextContent(
        `Buildidle · a new conversation since ${hhmm(fresh.createdAt)}`,
      );
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Workflow at /})
          .last(),
      )
      .toMatchTextContent(
        /^WorkflowSend → Buildnew conversation\d\d:\d\dReview it again\.$/,
      );
  });
});
