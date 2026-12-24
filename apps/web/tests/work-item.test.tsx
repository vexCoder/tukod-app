import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {addItem, callsTo, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

// The window as the design draws it: the page beside its properties.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

type Seeded = Awaited<ReturnType<typeof seedTask>> & {
  label: Record<string, string>;
};

/**
 * TUK-1, Google auth, in progress, with W3, Google OAuth client, being done
 * as the design shows it: its milestone, goals, labels and test cases. W1 and
 * W2 are done, and W4 is to do.
 */
async function seedGoogleAuth(b: FakeBackend): Promise<Seeded> {
  const at = await seedTask(b);
  const {projectId, taskId} = at;
  const seeded: Seeded = {...at, label: {}};
  for (const name of ['api', 'auth', 'db']) {
    seeded.label[name] = (
      await b.api.projects.labels.addLabel({projectId, name})
    ).id;
  }
  await b.api.tasks.milestones.addMilestone({
    taskId,
    title: 'Sign-in works',
    description: 'The OAuth client, its callback and the users table',
  });
  await b.api.tasks.goals.addGoal({
    taskId,
    text: 'People sign in with Google',
    description: 'Through the Google consent screen',
  });
  await b.api.tasks.goals.addGoal({
    taskId,
    text: 'Sessions survive a restart',
    description: 'Tokens live in the OS keychain and refresh on their own',
  });
  const inFirst = {milestone: 1};
  await addItem(b, at, 'Auth settings screen', {...inFirst, status: 'done'});
  await addItem(b, at, 'Users table', {...inFirst, status: 'done'});
  await addItem(b, at, 'Google OAuth client', {
    ...inFirst,
    description:
      'Add a Google OAuth client to infra-auth: build the consent URL, swap the code for tokens, and refresh them when they expire. Tokens never reach the logs.',
    labelIds: [seeded.label['api']!, seeded.label['auth']!],
    goals: [1, 2],
  });
  await addItem(b, at, 'Callback route and state check', inFirst);
  await b.api.tasks.board.moveTask({taskId, to: 'In progress'});
  b.startItem(taskId, 3);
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
      taskId,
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
      .element(issue.getByRole('region', {name: 'Outcome, from its agent'}))
      .toHaveTextContent(
        'Outcome, from its agentGoogleClient builds the consent URL, swaps codes for tokens and refreshes them.',
      );
  });

  it('says whether it is to do, being done or done, as the board does it', async () => {
    const {backend, taskId} = await openItem(4);
    await expect.element(property('Status')).toHaveTextContent('StatusTo do');

    backend.finishItem(taskId, 3);
    backend.startItem(taskId, 4);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusBeing done now');

    backend.finishItem(taskId, 4);
    await expect.element(property('Status')).toHaveTextContent('StatusDone');
  });

  it('shows the changes you asked for until they are done', async () => {
    const {backend, taskId} = await openItem(1, async (b, seeded) => {
      await b.api.tasks.board.requestChanges({
        taskId: seeded.taskId,
        items: [{number: 1, text: 'Say what the button does.'}],
      });
    });
    const asked = page.getByRole('region', {name: 'Changes asked for'});
    await expect
      .element(asked)
      .toHaveTextContent('Changes asked forSay what the button does.');
    // It was done: it is done again.
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo doChanges asked for');

    backend.finishItem(taskId, 1);

    await expect.element(asked).not.toBeInTheDocument();
    await expect.element(property('Status')).toHaveTextContent('StatusDone');
  });

  it('is only a step of its task: no comments, activity, moving, folder or agents of its own', async () => {
    await openItem(3);

    await expect
      .element(page.getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    expect(
      properties()
        .getByRole('region')
        .elements()
        .map(r => r.getAttribute('aria-label')),
    ).toEqual(['Status', 'Milestone', 'Goals', 'Labels']);
    expect(page.getByRole('region', {name: 'Activity'}).elements()).toEqual([]);
    expect(page.getByRole('textbox', {name: 'Message'}).elements()).toEqual([]);
    expect(
      page.getByRole('button', {name: 'Start', exact: true}).elements(),
    ).toEqual([]);
  });

  it('shows its milestone, goals and labels', async () => {
    await openItem(3);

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
    await expect.element(property('Labels').getByText('api')).toBeVisible();
    await expect.element(property('Labels').getByText('auth')).toBeVisible();
  });

  it('says when it is in no milestone and serves no goal', async () => {
    await openItem(5, async (b, seeded) => {
      await addItem(b, seeded, 'Spike: pick an OAuth library');
    });

    await expect
      .element(property('Milestone'))
      .toHaveTextContent('MilestoneIn no milestone');
    await expect
      .element(property('Goals'))
      .toHaveTextContent('GoalsIt serves no goal yet');
  });

  it('goes back to its task’s page from the window bar', async () => {
    const {history, projectId, taskId} = await openItem(3);

    await page.getByRole('link', {name: 'Back to TUK-1'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
  });

  it('says so once the work item is removed while it is open', async () => {
    const {backend, taskId} = await openItem(4);

    await backend.api.tasks.workItems.removeWorkItem({taskId, number: 4});

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W4'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'Back to TUK-1'}))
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

describe('editing it', () => {
  it('edits its title and description in place, saying who reads them', async () => {
    const {backend, taskId} = await openItem(3);

    await page.getByRole('button', {name: 'Edit'}).click();
    const form = page.getByRole('form', {name: 'Edit W3'});
    await expect
      .element(
        form.getByText(
          'Its agents read the new description on their next turn',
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

  it('adds a label to it', async () => {
    const {backend, taskId, label} = await openItem(3);

    await property('Labels').getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'db'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.workItems.updateWorkItem'))
      .toEqual([
        {
          taskId,
          number: 3,
          labelIds: [label['api'], label['auth'], label['db']],
        },
      ]);
    expect(backend.workItems.find(i => i.number === 3)?.labelIds).toEqual([
      label['api'],
      label['auth'],
      label['db'],
    ]);
  });

  it('removes it after asking, and goes back to its task’s page', async () => {
    const {backend, history, projectId, taskId} = await openItem(4);

    await page.getByRole('button', {name: 'Remove W4'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-1-W4?'});
    await expect
      .element(
        dialog.getByText(
          'Its test cases go with it. What it changed in the task’s folder stays. This can’t be undone.',
        ),
      )
      .toBeVisible();
    await dialog.getByRole('button', {name: 'Remove work item'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([
      {taskId, number: 4},
    ]);
    await expect
      .element(page.getByRole('link', {name: 'Google OAuth client'}))
      .toBeVisible();
    expect(
      page
        .getByRole('link', {name: 'Callback route and state check'})
        .elements(),
    ).toEqual([]);
  });

  it('is not removed while it is being done, and says why', async () => {
    const {history, projectId, taskId} = await openItem(3);

    await page.getByRole('button', {name: 'Remove W3'}).click();
    await page
      .getByRole('alertdialog', {name: 'Remove TUK-1-W3?'})
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .element(page.getByRole('article').getByRole('alert'))
      .toHaveTextContent(
        'W3 is being done now. Move the task out of its column first, which stops it.',
      );
    expect(history.location.pathname).toBe(
      `/projects/${projectId}/tasks/${taskId}/items/3`,
    );
  });
});

describe('its archived task', () => {
  it('can only be read, under its banner', async () => {
    await openItem(1, (b, {taskId}) => b.archive(taskId));

    await expect
      .element(page.getByRole('region', {name: 'Archived'}))
      .toHaveTextContent(
        'Archived a moment ago.You can read it, not change it.Delete task…',
      );
    for (const name of [
      'Edit',
      'Remove W1',
      'Add a test case',
      'Add a label',
    ]) {
      await expect
        .element(page.getByRole('button', {name, exact: true}))
        .not.toBeInTheDocument();
    }
  });
});
