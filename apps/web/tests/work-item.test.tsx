import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it: the page beside its properties.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface Seeded {
  projectId: string;
  taskId: string;
  column: Record<'todo' | 'doing' | 'review' | 'done', string>;
  transition: Record<'start' | 'finish' | 'approve' | 'changes', string>;
  tag: Record<string, string>;
}

const ROOT = 'W:\\worktrees\\TUK-1';

/**
 * TUK-1, Google auth, with W3, Google OAuth client, in progress as the
 * design shows it: its milestone, goals, tags and test cases. W1 is in
 * review and W4 in Todo.
 */
async function seedGoogleAuth(b: FakeBackend): Promise<Seeded> {
  const {projectId} = withProject(b, 'tukod');
  const task = await b.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  b.tasks.find(t => t.id === task.id)!.worktreePath = ROOT;
  const board = (await b.api.tasks.board.getBoard({taskId: task.id}))!;
  const id = (name: string) => board.columns.find(c => c.name === name)!.id;
  const way = (name: string) => board.transitions.find(t => t.name === name)!;
  const seeded: Seeded = {
    projectId,
    taskId: task.id,
    column: {
      todo: id('Todo'),
      doing: id('In progress'),
      review: id('Review'),
      done: id('Done'),
    },
    transition: {
      start: way('Start').id,
      finish: way('Finish').id,
      approve: way('Approve').id,
      changes: way('Changes requested').id,
    },
    tag: {},
  };
  // Finishing moves it on only once lint passes.
  b.transitions.find(t => t.id === seeded.transition.finish)!.before = [
    {type: 'run_check', command: 'pnpm lint'},
  ];
  for (const name of ['api', 'auth', 'db']) {
    seeded.tag[name] = (await b.api.projects.tags.addTag({projectId, name})).id;
  }
  await b.api.tasks.milestones.addMilestone({
    taskId: task.id,
    title: 'Sign-in works',
    description: 'The OAuth client, its callback and the users table',
  });
  await b.api.tasks.goals.addGoal({
    taskId: task.id,
    text: 'People sign in with Google',
    description: 'Through the Google consent screen',
  });
  await b.api.tasks.goals.addGoal({
    taskId: task.id,
    text: 'Sessions survive a restart',
    description: 'Tokens live in the OS keychain and refresh on their own',
  });
  const add = async (
    title: string,
    column: keyof Seeded['column'],
    more: {description?: string; tags?: string[]; goals?: number[]} = {},
  ) => {
    const item = await b.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title,
      description: more.description ?? '',
      milestone: 1,
      goals: more.goals ?? [],
      tagIds: (more.tags ?? []).map(t => seeded.tag[t]!),
    });
    b.changeWorkItem(task.id, item.number, {columnId: seeded.column[column]});
  };
  await add('Auth settings screen', 'review', {
    tags: ['ui', 'api'].filter(t => t in seeded.tag),
  });
  await add('Users table', 'doing', {tags: ['db']});
  await add('Google OAuth client', 'doing', {
    description:
      'Add a Google OAuth client to infra-auth: build the consent URL, swap the code for tokens, and refresh them when they expire. Tokens never reach the logs.',
    tags: ['api', 'auth'],
    goals: [1, 2],
  });
  await add('Callback route and state check', 'todo');
  const tests: Array<
    [string, string, 'passed' | 'failed' | 'untested', string | null]
  > = [
    [
      'Builds the consent URL',
      'Has the client id, the scopes and a state',
      'passed',
      null,
    ],
    [
      'Refreshes an expired token',
      'A new access token comes back',
      'passed',
      null,
    ],
    [
      'Keeps tokens out of the logs',
      'No token text in any log line',
      'failed',
      'The access token shows in a debug line, google-client.ts:88',
    ],
    ['Retries once on a 5xx', 'One retry, then the error', 'untested', null],
  ];
  for (const [text, expected, status, note] of tests) {
    const made = await b.api.tasks.testCases.addTestCase({
      taskId: task.id,
      number: 3,
      text,
      expected,
    });
    Object.assign(
      b.testCases.find(t => t.id === made.id)!,
      {status, note},
    );
  }
  return seeded;
}

/** The app on a work item's page, seeded as `more` says. */
async function openItem(
  number: number,
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const app = await renderAppAfter(async b => {
    seeded = await seedGoogleAuth(b);
    await more?.(b, seeded);
    return `/projects/${seeded.projectId}/tasks/${seeded.taskId}/items/${number}`;
  });
  await expect
    .element(page.getByRole('complementary', {name: 'Properties'}))
    .toBeVisible();
  return {...app, ...seeded};
}

const properties = () => page.getByRole('complementary', {name: 'Properties'});
const property = (name: string) => properties().getByRole('region', {name});
const thread = () => page.getByRole('log', {name: 'Thread'});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

describe('a work item’s page', () => {
  it('shows it as an issue: its key, title and description, and what its agent said it did', async () => {
    await openItem(3, (b, {taskId}) => {
      b.changeWorkItem(taskId, 3, {
        outcome:
          'GoogleClient builds the consent URL, swaps codes for tokens and refreshes them.',
      });
    });
    const issue = page.getByRole('article', {name: 'W3 Google OAuth client'});

    await expect.element(issue.getByText('TUK-1-W3')).toBeVisible();
    await expect
      .element(issue.getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    await expect
      .element(
        issue.getByText(
          'Add a Google OAuth client to infra-auth: build the consent URL, swap the code for tokens, and refresh them when they expire. Tokens never reach the logs.',
        ),
      )
      .toBeVisible();
    await expect
      .element(issue.getByRole('region', {name: 'Outcome, from Claude Code'}))
      .toHaveTextContent(
        'Outcome, from Claude CodeGoogleClient builds the consent URL, swaps codes for tokens and refreshes them.',
      );
  });

  it('shows where it is, what its agent may do there and how it moves on', async () => {
    await openItem(3, (b, {taskId}) => {
      const session = b.addWorkItemSession(taskId, 3);
      b.setStatus(session.id, 'working');
    });

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Claude Code is workingClaude Code can change code here',
      );
    await expect
      .element(property('Move to'))
      .toHaveTextContent(
        'Move toNothing you move from hereGoes to Review by itself when Claude Code finishes and pnpm lint passes.',
      );
  });

  it('shows its approval, milestone, goals and tags', async () => {
    await openItem(3);

    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalNot approvedApprove');
    await expect
      .element(property('Milestone'))
      .toHaveTextContent(
        'MilestoneM1Sign-in worksThe OAuth client, its callback and the users table',
      );
    await expect
      .element(property('Goals'))
      .toHaveTextContent(
        'GoalsG1People sign in with GoogleThrough the Google consent screenG2Sessions survive a restartTokens live in the OS keychain and refresh on their own',
      );
    await expect.element(property('Tags').getByText('api')).toBeVisible();
    await expect.element(property('Tags').getByText('auth')).toBeVisible();
  });

  it('goes back to the board from the window bar', async () => {
    const {history, projectId, taskId} = await openItem(3);

    await page.getByRole('link', {name: 'Back to Board'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
  });

  it('says so once the work item is removed while it is open', async () => {
    const {backend, taskId} = await openItem(3);

    await backend.api.tasks.workItems.removeWorkItem({taskId, number: 3});

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W3'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'Back to Board'}))
      .toBeVisible();
  });
});

describe('its test cases', () => {
  it('shows each with its mark, what it checks and what should happen, and what the failing one said', async () => {
    await openItem(3);
    const section = page.getByRole('region', {name: 'Test cases'});

    await expect.element(section.getByText('2 of 4 passed')).toBeVisible();
    expect(
      section
        .getByRole('listitem')
        .elements()
        .map(row => row.textContent),
    ).toEqual([
      'T1Builds the consent URL· Has the client id, the scopes and a state',
      'T2Refreshes an expired token· A new access token comes back',
      'T3Keeps tokens out of the logs· No token text in any log lineThe access token shows in a debug line, google-client.ts:88',
      'T4Retries once on a 5xx· One retry, then the error',
    ]);
    expect(
      section
        .getByRole('img')
        .elements()
        .map(mark => mark.getAttribute('aria-label')),
    ).toEqual(['Passed', 'Passed', 'Failed', 'Not tested yet']);
  });

  it('adds a test case', async () => {
    const {backend, taskId} = await openItem(3);
    const section = page.getByRole('region', {name: 'Test cases'});

    await section.getByRole('button', {name: 'Add a test case'}).click();
    const form = section.getByRole('form', {name: 'New test case'});
    await expect.element(form.getByText('Becomes T5')).toBeVisible();
    await form.getByLabelText('What it checks').fill('Signs out cleanly');
    await form
      .getByLabelText('What should happen')
      .fill('The keychain has no token after');
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    await expect.element(section.getByText('Signs out cleanly')).toBeVisible();
    await expect.element(section.getByText('2 of 5 passed')).toBeVisible();
    expect(callsTo(backend, 'tasks.testCases.addTestCase')).toEqual([
      {
        taskId,
        number: 3,
        text: 'Signs out cleanly',
        expected: 'The keychain has no token after',
      },
    ]);
  });
});

describe('its changes', () => {
  it('shows each file its agents changed with its counts, the first open to its diff', async () => {
    await openItem(3, (b, {taskId}) => {
      const session = b.addWorkItemSession(taskId, 3);
      b.setStatus(session.id, 'working');
      b.agentDoes(session.id, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'completed',
          locations: [{path: `${ROOT}\\src\\google-client.ts`, line: 84}],
          content: [
            {
              type: 'diff',
              path: `${ROOT}\\src\\google-client.ts`,
              oldText:
                "  async refresh(token: Token) {\n      grant_type: 'refresh',\n    });",
              newText:
                "  async refresh(token: Token) {\n      grant_type: 'refresh_token',\n      refresh_token: token.refresh,\n    });",
            },
          ],
        },
      });
      b.agentDoes(session.id, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't2',
          title: 'Write index.ts',
          kind: 'edit',
          status: 'completed',
          content: [
            {
              type: 'diff',
              path: `${ROOT}\\src\\index.ts`,
              oldText: null,
              newText: "export {GoogleClient} from './google-client';",
            },
          ],
        },
      });
    });
    const changes = page.getByRole('region', {name: 'Changes'});

    await expect.element(changes.getByText('2 files · +3 −1')).toBeVisible();
    await expect
      .element(changes.getByText('updating as Claude Code works'))
      .toBeVisible();
    await expect.element(changes.getByText('@@ -84,3 +84,4 @@')).toBeVisible();
    expect(
      changes
        .getByText(/refresh/)
        .elements()
        .map(line => [line.getAttribute('data-kind'), line.textContent]),
    ).toEqual([
      // Each line's number from the hunk's head: a removed one's in the old
      // file, the rest in the new.
      ['context', '84   async refresh(token: Token) {'],
      ['remove', "85-      grant_type: 'refresh',"],
      ['add', "85+      grant_type: 'refresh_token',"],
      ['add', '86+      refresh_token: token.refresh,'],
    ]);
    await changes.getByRole('button', {name: /src\/index\.ts/}).click();
    // A new file's one line is numbered from 1.
    await expect.element(changes.getByText('@@ -0,0 +1,1 @@')).toBeVisible();
    await expect
      .element(
        changes.getByText("1+export {GoogleClient} from './google-client';"),
      )
      .toBeVisible();
  });

  it('numbers each region of a finished edit from where Claude Code says it starts', async () => {
    const path = `${ROOT}\\src\\google-client.ts`;
    await openItem(3, (b, {taskId}) => {
      const session = b.addWorkItemSession(taskId, 3);
      // What the edit asked for, unnumbered while it is being made,
      b.agentDoes(session.id, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'pending',
          locations: [{path}],
          content: [
            {
              type: 'diff',
              path,
              oldText: "  scope: 'email',",
              newText: "  scope: 'email profile',",
            },
          ],
        },
      });
      // then, once made, each region with where it starts, as the adapter
      // sends it: the first adds a line, so the second starts a line later.
      b.agentDoes(session.id, {
        type: 'event',
        event: 'tool_update',
        data: {
          toolCallId: 't1',
          _meta: {
            claudeCode: {
              toolName: 'Edit',
              toolResponse: {
                filePath: path,
                structuredPatch: [
                  {oldStart: 12, oldLines: 2, newStart: 12, newLines: 3},
                  {oldStart: 40, oldLines: 2, newStart: 41, newLines: 2},
                ],
              },
            },
          },
          locations: [
            {path, line: 12},
            {path, line: 41},
          ],
          content: [
            {
              type: 'diff',
              path,
              oldText: "const auth = {\n  scope: 'email',",
              newText:
                "const auth = {\n  scope: 'email profile',\n  prompt: 'consent',",
            },
            {
              type: 'diff',
              path,
              oldText: '  refresh() {\n    return null;',
              newText: '  refresh() {\n    return this.token;',
            },
          ],
        },
      });
      b.agentDoes(session.id, {
        type: 'event',
        event: 'tool_update',
        data: {toolCallId: 't1', status: 'completed'},
      });
    });
    const changes = page.getByRole('region', {name: 'Changes'});

    await expect.element(changes.getByText('1 file · +3 −2')).toBeVisible();
    await expect.element(changes.getByText('@@ -12,2 +12,3 @@')).toBeVisible();
    await expect.element(changes.getByText('@@ -40,2 +41,2 @@')).toBeVisible();
    expect(
      changes
        .getByText(/return/)
        .elements()
        .map(line => [line.getAttribute('data-kind'), line.textContent]),
    ).toEqual([
      ['remove', '41-    return null;'],
      ['add', '42+    return this.token;'],
    ]);
  });

  it('shows no changes while its agents have changed nothing', async () => {
    await openItem(3);

    await expect
      .element(page.getByRole('region', {name: 'Changes'}))
      .not.toBeInTheDocument();
  });
});

/** Logs a whole message from the agent in a session, a moment after the last. */
function says(b: FakeBackend, sessionId: string, text: string) {
  b.agentDoes(sessionId, {type: 'message', text});
}

describe('its comments', () => {
  it('shows what its agents were told and said, and what the board did, as one story', async () => {
    await openItem(3, (b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 3);
      b.agentDoes(own.id, {
        type: 'event',
        event: 'moved',
        data: {
          transition: 'Start',
          from: 'Todo',
          to: 'In progress',
          by: 'person',
        },
      });
      says(
        b,
        own.id,
        'T1 and T2 pass. T3 fails: a debug line prints the token.',
      );
      b.agentDoes(own.id, {
        type: 'event',
        event: 'check_ran',
        data: {
          command: 'pnpm lint',
          folder: ROOT,
          exitCode: 1,
          timedOut: false,
          output: '89:5  error  Unexpected console statement',
        },
      });
    });

    await expect
      .element(thread().getByText('Moved', {exact: true}))
      .toBeVisible();
    await expect
      .element(thread().getByText('Todo', {exact: true}))
      .toBeVisible();
    await expect
      .element(
        thread().getByText(
          'T1 and T2 pass. T3 fails: a debug line prints the token.',
        ),
      )
      .toBeVisible();
    await expect
      .element(
        thread().getByRole('button', {name: /Check failed.*pnpm lint.*exit 1/}),
      )
      .toBeVisible();
    // The failure is its one line, beside where it is.
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Check failed · pnpm lint, exit 1Claude Code can change code here',
      );
  });

  it('shows every session’s story, or one session’s when it is picked', async () => {
    await openItem(1, (b, {taskId, column: columns}) => {
      const own = b.addWorkItemSession(taskId, 1);
      says(b, own.id, 'The settings screen is built.');
      const review = b.addWorkItemSession(taskId, 1);
      b.sessions.find(s => s.id === review.id)!.columnId = columns.review;
      says(b, review.id, 'The review found nothing to fix.');
    });

    await expect
      .element(thread().getByText('The settings screen is built.'))
      .toBeVisible();
    await expect
      .element(thread().getByText('The review found nothing to fix.'))
      .toBeVisible();

    await page.getByRole('combobox', {name: 'Sessions'}).click();
    await page.getByRole('option', {name: 'Review’s session'}).click();

    await expect
      .element(thread().getByText('The settings screen is built.'))
      .not.toBeInTheDocument();
    await expect
      .element(thread().getByText('The review found nothing to fix.'))
      .toBeVisible();
  });

  it('sends a comment to the agent working on it, and shows it in the story', async () => {
    const {backend, taskId} = await openItem(3);
    const composer = page.getByRole('textbox', {name: 'Message'});
    await expect
      .element(composer)
      .toHaveAttribute('placeholder', 'Leave a comment for Claude Code…');

    await composer.fill('Drop the debug line that prints the token.');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(thread().getByText('Drop the debug line that prints the token.'))
      .toBeVisible();
    await expect.element(composer).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.commentOnWorkItem')).toEqual([
      {taskId, number: 3, text: 'Drop the debug line that prints the token.'},
    ]);
  });

  it('stops the turn its agent is on', async () => {
    const {backend} = await openItem(3, (b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 3);
      b.agentHolds(own.id);
    });
    const own = backend.sessions.at(-1)!;
    await page
      .getByRole('textbox', {name: 'Message'})
      .fill('Fix the lint error first.');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(
        page.getByRole('region', {name: 'Comments'}).getByText('working'),
      )
      .toBeVisible();
    await expect
      .element(page.getByText('a comment stops its turn and goes next'))
      .toBeVisible();

    await page.getByRole('button', {name: 'Stop'}).click();

    await expect.element(thread().getByText('Stopped')).toBeVisible();
    expect(callsTo(backend, 'sessions.stopSession')).toEqual([
      {sessionId: own.id},
    ]);
  });

  it('says why a comment was refused', async () => {
    const {backend, taskId} = await openItem(3);
    // The work item is gone by the time the comment is sent.
    backend.workItems.splice(
      backend.workItems.findIndex(i => i.taskId === taskId && i.number === 3),
      1,
    );

    await page.getByRole('textbox', {name: 'Message'}).fill('Hello?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('region', {name: 'Comments'}).getByRole('alert'))
      .toHaveTextContent('The task has no work item W3.');
  });

  it('follows what comes in only once you are at the bottom of the page', async () => {
    const {backend} = await openItem(3, (b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 3);
      for (let step = 1; step <= 30; step += 1) {
        says(b, own.id, `Step ${step} is done.`);
      }
    });
    const own = backend.sessions.at(-1)!;
    const main = page.getByRole('main').element() as HTMLElement;
    const fromBottom = () =>
      main.scrollHeight - main.scrollTop - main.clientHeight;
    await expect
      .element(thread().getByText('Step 30 is done.'))
      .toBeInTheDocument();
    expect(main.scrollTop).toBe(0);

    // At the top, it stays put.
    says(backend, own.id, 'Step 31 is done.');
    await expect
      .element(thread().getByText('Step 31 is done.'))
      .toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(main.scrollTop).toBe(0);

    // At the bottom, it follows.
    main.scrollTop = main.scrollHeight;
    await expect.poll(fromBottom).toBeLessThan(24);
    await new Promise(resolve => setTimeout(resolve, 100));
    says(backend, own.id, 'Step 32 is done.');
    await expect
      .element(thread().getByText('Step 32 is done.'))
      .toBeInTheDocument();
    await expect.poll(fromBottom).toBeLessThan(24);
  });

  it('answers what its agent asks to run', async () => {
    const {backend} = await openItem(2, (b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 2);
      b.setStatus(own.id, 'working');
      b.agentDoes(own.id, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
    });
    const own = backend.sessions.at(-1)!;
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Asks to run pnpm db:migrateClaude Code can change code here',
      );

    await thread().getByRole('button', {name: 'Allow'}).click();

    await expect.element(thread().getByText('Allowed')).toBeVisible();
    expect(callsTo(backend, 'sessions.answerPermission')).toEqual([
      {sessionId: own.id, toolCallId: 't9', decision: 'allow'},
    ]);
  });

  it('answers the question its agent asked, and the agent hears it', async () => {
    const {backend, taskId} = await openItem(3, (b, {taskId: task}) => {
      const own = b.addWorkItemSession(task, 3);
      const item = b.workItems.find(i => i.taskId === task && i.number === 3)!;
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
        id: 'question-2',
        taskId: task,
        number: 2,
        text: 'Which scopes do we ask for?',
        options,
        multiple: false,
        chosenOptions: [],
        customAnswer: null,
        answeredAt: null,
        workItemId: item.id,
        sessionId: own.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      b.agentDoes(own.id, {
        type: 'event',
        event: 'question_asked',
        data: {
          number: 2,
          text: 'Which scopes do we ask for?',
          options,
          multiple: false,
        },
      });
    });
    const question = page.getByRole('form', {
      name: 'Q2 Which scopes do we ask for?',
    });
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Q2 Which scopes do we ask for?Claude Code can change code here',
      );
    await expect
      .element(question.getByText('The answer goes to Claude Code on W3'))
      .toBeVisible();

    await question.getByRole('radio', {name: /openid email profile/}).click();
    await question.getByRole('button', {name: 'Answer'}).click();

    await expect.element(question).not.toBeInTheDocument();
    await expect.element(thread().getByText('Q2 answered →')).toBeVisible();
    await expect
      .element(thread().getByText('openid email profile', {exact: true}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId, number: 2, answer: {options: [0]}},
    ]);
  });
});

describe('editing it', () => {
  it('edits its title and description in place, saying who reads them', async () => {
    const {backend, taskId} = await openItem(3);

    await page.getByRole('button', {name: 'Edit'}).click();
    const form = page.getByRole('form', {name: 'Edit W3'});
    await expect
      .element(
        form.getByText(
          'Claude Code reads the new description on its next turn',
        ),
      )
      .toBeVisible();
    await form
      .getByRole('textbox', {name: 'Title'})
      .fill('Google OAuth client, no logs');
    await form
      .getByRole('textbox', {name: 'Description'})
      .fill(
        'Consent URL, token swap and refresh; tokens never reach the logs.',
      );
    await form.getByRole('button', {name: 'Save'}).click();

    await expect.element(form).not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('heading', {name: 'Google OAuth client, no logs'}),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'Consent URL, token swap and refresh; tokens never reach the logs.',
        ),
      )
      .toBeVisible();
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([
      {
        taskId,
        number: 3,
        title: 'Google OAuth client, no logs',
        description:
          'Consent URL, token swap and refresh; tokens never reach the logs.',
      },
    ]);
    expect(backend.workItems.find(i => i.number === 3)?.title).toBe(
      'Google OAuth client, no logs',
    );
  });

  it('leaves it as it was when the edit is cancelled', async () => {
    const {backend} = await openItem(3);

    await page.getByRole('button', {name: 'Edit'}).click();
    const form = page.getByRole('form', {name: 'Edit W3'});
    await form.getByRole('textbox', {name: 'Title'}).fill('Something else');
    await form.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(form).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([]);
  });

  it('says why an edit was refused, keeping the edit open', async () => {
    const {backend, taskId} = await openItem(3);
    await page.getByRole('button', {name: 'Edit'}).click();
    const form = page.getByRole('form', {name: 'Edit W3'});
    await form.getByRole('textbox', {name: 'Title'}).fill('Renamed');
    backend.workItems.splice(
      backend.workItems.findIndex(i => i.taskId === taskId && i.number === 3),
      1,
    );

    await form.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('article').getByRole('alert'))
      .toHaveTextContent('The task has no work item W3.');
    await expect
      .element(form.getByRole('textbox', {name: 'Title'}))
      .toHaveValue('Renamed');
  });

  it('adds a tag to it', async () => {
    const {backend, taskId, tag} = await openItem(3);

    await property('Tags').getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.workItems.updateWorkItem'))
      .toEqual([
        {taskId, number: 3, tagIds: [tag['api'], tag['auth'], tag['db']]},
      ]);
    expect(backend.workItems.find(i => i.number === 3)?.tagIds).toEqual([
      tag['api'],
      tag['auth'],
      tag['db'],
    ]);
  });

  it('removes it after asking, and goes back to the board', async () => {
    const {backend, history, projectId, taskId} = await openItem(3);

    await page.getByRole('button', {name: 'Remove W3'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-1-W3?'});
    await dialog.getByRole('button', {name: 'Remove work item'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([
      {taskId, number: 3},
    ]);
    await expect
      .element(page.getByRole('article', {name: 'W3 Google OAuth client'}))
      .not.toBeInTheDocument();
  });
});

describe('approving it', () => {
  it('approves it, and takes the approval back, asking for the task’s status each time', async () => {
    const {backend, taskId} = await openItem(3);

    await property('Approval').getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalApprovedTake back');
    expect(
      backend.workItems.find(i => i.number === 3)?.approvedAt,
    ).not.toBeNull();
    const asked = () => backend.calls.map(c => c.path);
    expect(asked().lastIndexOf('tasks.getTask')).toBeGreaterThan(
      asked().indexOf('tasks.workItems.approveWorkItem'),
    );

    await property('Approval').getByRole('button', {name: 'Take back'}).click();

    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalNot approvedApprove');
    expect(callsTo(backend, 'tasks.workItems.unapproveWorkItem')).toEqual([
      {taskId, number: 3},
    ]);
    expect(backend.workItems.find(i => i.number === 3)?.approvedAt).toBeNull();
  });
});

describe('moving it from its page', () => {
  it('moves it along a transition the person takes', async () => {
    const {backend, taskId, transition} = await openItem(1);

    await property('Move to')
      .getByRole('button', {name: 'Approve → Done'})
      .click();

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusDone· Waits for youYou work it here');
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([
      {taskId, number: 1, transitionId: transition.approve},
    ]);
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing you move from here');
  });

  it('asks what a transition needs filled in first', async () => {
    const {backend, taskId, transition} = await openItem(1);

    await property('Move to')
      .getByRole('button', {name: 'Changes requested → In progress'})
      .click();
    const form = page.getByRole('form', {
      name: 'Move W1 along Changes requested',
    });
    await form.getByLabelText('What to fix').fill('Keep auth.provider');
    await form.getByRole('button', {name: 'Changes requested'}).click();

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Claude Code is idleClaude Code can change code here',
      );
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([
      {
        taskId,
        number: 1,
        transitionId: transition.changes,
        form: 'Keep auth.provider',
      },
    ]);
  });

  it('shows the prompt a column’s agent is sent as the work item arrives', async () => {
    await openItem(1);

    await property('Move to')
      .getByRole('button', {name: 'Changes requested → In progress'})
      .click();
    const form = page.getByRole('form', {
      name: 'Move W1 along Changes requested',
    });
    await form.getByLabelText('What to fix').fill('Keep auth.provider');
    await form.getByRole('button', {name: 'Changes requested'}).click();

    await expect
      .element(thread().getByText('Do this work item.'))
      .toBeVisible();
    await expect.element(thread().getByText('step instructions')).toBeVisible();
    await expect
      .element(thread().getByText('In progress').first())
      .toBeVisible();
  });

  it('says why a check refused the move, leaving it where it was', async () => {
    await openItem(1, (b, {transition}) => {
      b.transitions.find(t => t.id === transition.approve)!.before = [
        {type: 'test_cases_passed'},
      ];
      b.testCases.push({
        id: 'case-w1',
        workItemId: b.workItems.find(i => i.number === 1)!.id,
        number: 1,
        text: 'Shows who is signed in',
        expected: '',
        status: 'untested',
        note: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    await property('Move to')
      .getByRole('button', {name: 'Approve → Done'})
      .click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent('Approve refused: Not passed yet: T1 (untested).');
    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusReview· Approve refused: Not passed yet: T1 (untested).Claude Code can only read here',
      );
  });

  it('starts it from the window bar when it hasn’t started', async () => {
    const {backend, taskId} = await openItem(4);

    await page.getByRole('button', {name: 'Start'}).click();

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Claude Code is idleClaude Code can change code here',
      );
    expect(callsTo(backend, 'tasks.board.startWorkItems')).toEqual([
      {taskId, numbers: [4]},
    ]);
    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();
  });
});

describe('a work item’s context', () => {
  it('lists each session working it, reads one when asked, and opens its breakdown', async () => {
    await page.viewport(1440, 900);
    let sessionId = '';
    const {backend} = await openItem(3, (b, {taskId}) => {
      sessionId = b.addWorkItemSession(taskId, 3).id;
    });
    const context = property('Context');
    const entry = context.getByRole('button', {name: /^Claude Code on W3/});
    await expect.element(entry).toBeVisible();
    await expect.element(context.getByText(/not read yet/)).toBeVisible();

    await context.getByRole('button', {name: 'Read', exact: true}).click();

    await expect.element(context.getByText('read just now')).toBeVisible();
    await expect
      .element(entry)
      .toHaveAccessibleName('Claude Code on W3, 54% used');
    expect(callsTo(backend, 'sessions.readContext')).toEqual([{sessionId}]);
    await entry.click();
    const breakdown = page.getByRole('region', {
      name: 'Context of Claude Code on W3',
    });
    await expect
      .element(breakdown.getByRole('list', {name: 'What fills it'}))
      .toBeVisible();
    await expect.element(breakdown.getByText('Read just now')).toBeVisible();
  });

  it('shows no Context while no session works it', async () => {
    await openItem(3);

    await expect.element(property('Status')).toBeVisible();
    await expect.element(property('Context')).not.toBeInTheDocument();
  });
});
