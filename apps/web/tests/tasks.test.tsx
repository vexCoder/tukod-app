import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {TaskType} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a row's title, line and meta.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const main = () => page.getByRole('main');
const bar = () => page.getByRole('banner');
const sidebar = (project = 'linkhq') =>
  page.getByRole('navigation', {name: `${project} pages`});
const dialog = () => page.getByRole('dialog', {name: 'New task'});

type Place = 'Todo' | 'In progress' | 'Review' | 'Done' | 'approved';

/** A task with a work item in each place given, its board copied from Default. */
async function seedTask(
  b: FakeBackend,
  projectId: string,
  title: string,
  {type = 'feat', items = []}: {type?: TaskType; items?: Place[]} = {},
) {
  const task = await b.api.tasks.createTask({projectId, title, type});
  const board = await b.api.tasks.board.getBoard({taskId: task.id});
  for (const [at, place] of items.entries()) {
    const item = await b.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: `Step ${at + 1}`,
    });
    const column = board!.columns.find(
      c => c.name === (place === 'approved' ? 'Done' : place),
    )!;
    b.changeWorkItem(task.id, item.number, {
      columnId: column.id,
      ...(place === 'approved' && {approvedAt: new Date()}),
    });
  }
  return task;
}

/** As if everything about the task last changed `ms` ago. */
function age(b: FakeBackend, taskId: string, ms: number) {
  const at = new Date(Date.now() - ms);
  b.tasks.find(t => t.id === taskId)!.updatedAt = at;
  for (const w of b.workItems.filter(i => i.taskId === taskId))
    w.updatedAt = at;
  for (const q of b.questions.filter(i => i.taskId === taskId)) {
    q.updatedAt = at;
  }
}

/** The text of the task's row in the list, from its status to its age. */
function rowText(title: string): string | null {
  const link = main()
    .getByRole('link', {name: title, exact: true})
    .elements()[0];
  return link?.parentElement?.textContent ?? null;
}

const groups = () =>
  main()
    .getByRole('button')
    .elements()
    .map(b => b.getAttribute('aria-label'));

const rows = () =>
  main()
    .getByRole('link')
    .elements()
    .map(a => a.textContent);

describe('the Tasks list', () => {
  it('groups the project’s tasks by where each is, newest first, each with its line, work items done, type and age', async () => {
    let projectId = '';
    await renderAppAfter(async b => {
      projectId = withProject(b).projectId;
      const approved = await seedTask(
        b,
        projectId,
        'Plain worktrees on no branch',
        {
          items: ['approved', 'approved'],
        },
      );
      const done = await seedTask(
        b,
        projectId,
        'Show each work item’s own diff',
        {
          items: ['Done', 'Done', 'Done'],
        },
      );
      const docs = await seedTask(b, projectId, 'Workflow docs', {
        type: 'docs',
      });
      await b.api.tasks.questions.askQuestion({
        taskId: docs.id,
        text: 'Which pages should it cover?',
      });
      const fix = await seedTask(
        b,
        projectId,
        'Stop test runs outliving the board',
        {
          type: 'fix',
          items: ['In progress', 'Todo'],
        },
      );
      const old = await seedTask(b, projectId, 'An old idea', {type: 'chore'});
      await b.api.tasks.cancelTask({id: old.id});
      const auth = await seedTask(b, projectId, 'Google auth', {
        items: ['approved', 'In progress', 'Todo', 'Todo', 'Todo', 'Todo'],
      });
      age(b, approved.id, 2 * DAY + HOUR);
      age(b, done.id, 4 * HOUR + MINUTE);
      age(b, docs.id, HOUR + MINUTE);
      age(b, fix.id, 3 * MINUTE + 30_000);
      age(b, old.id, 9 * DAY);
      age(b, auth.id, 12 * MINUTE + 30_000);
      return `/projects/${projectId}/tasks`;
    });

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Tasks'}))
      .toBeVisible();
    await expect.element(bar().getByText('6', {exact: true})).toBeVisible();
    await expect
      .element(main().getByRole('button', {name: 'In progress, 2'}))
      .toBeVisible();
    expect(groups()).toEqual([
      'In progress, 2',
      'Planning, 1',
      'Done, 1',
      'Approved, 1',
      'Cancelled, 1',
    ]);
    // Cancelled starts closed.
    expect(rows()).toEqual([
      'Google auth',
      'Stop test runs outliving the board',
      'Workflow docs',
      'Show each work item’s own diff',
      'Plain worktrees on no branch',
    ]);
    await expect
      .poll(() => rowText('Google auth'))
      .toBe('LIN-6Google auth1/6feat12m');
    await expect
      .poll(() => rowText('Stop test runs outliving the board'))
      .toBe('LIN-4Stop test runs outliving the board0/2fix3m');
    await expect
      .poll(() => rowText('Workflow docs'))
      .toBe('LIN-3Workflow docsQ1Which pages should it cover?docs1h');
    await expect
      .poll(() => rowText('Show each work item’s own diff'))
      .toBe(
        'LIN-2Show each work item’s own diff3 work items wait for your OK3/3feat4h',
      );
    await expect
      .poll(() => rowText('Plain worktrees on no branch'))
      .toBe('LIN-1Plain worktrees on no branch2/2feat2d');
    await expect
      .element(main().getByRole('img', {name: 'Approved'}).last())
      .toBeVisible();
    await expect.element(main().getByLabelText('2/2 work items')).toBeVisible();
  });

  it('opens a closed group from its band', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      const old = await seedTask(b, projectId, 'An old idea', {type: 'chore'});
      await b.api.tasks.cancelTask({id: old.id});
      return `/projects/${projectId}/tasks`;
    });

    await expect
      .element(main().getByRole('button', {name: 'Cancelled, 1'}))
      .toBeVisible();
    expect(rows()).toEqual([]);
    await main().getByRole('button', {name: 'Cancelled, 1'}).click();

    await expect
      .element(main().getByRole('link', {name: 'An old idea'}))
      .toBeVisible();
  });

  it('shows what a work item’s agent is doing, then what it waits on you for', async () => {
    let session = '';
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      const task = await seedTask(
        b,
        projectId,
        'Stop test runs outliving the board',
        {
          type: 'fix',
          items: ['In progress'],
        },
      );
      session = b.addWorkItemSession(task.id, 1).id;
      b.setStatus(session, 'working');
      b.agentDoes(session, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'pnpm test',
          kind: 'execute',
          status: 'in_progress',
          rawInput: {command: 'pnpm test'},
        },
      });
      return `/projects/${projectId}/tasks`;
    });

    await expect
      .poll(() => rowText('Stop test runs outliving the board'))
      .toBe('LIN-1Stop test runs outliving the boardW1Ran pnpm test0/1fixnow');

    backend.agentDoes(session, {
      type: 'permission',
      toolCallId: 't2',
      title: 'pnpm db:migrate',
    });

    await expect
      .poll(() => rowText('Stop test runs outliving the board'))
      .toBe(
        'LIN-1Stop test runs outliving the boardW1Asks to runpnpm db:migrate0/1fixnow',
      );
  });

  it('shows what refused a work item’s last move as failed while no agent is busy, until a move clears it', async () => {
    let taskId = '';
    let transitionId = '';
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      const task = await seedTask(
        b,
        projectId,
        'Stop test runs outliving the board',
        {
          type: 'fix',
          items: ['Todo'],
        },
      );
      taskId = task.id;
      const board = await b.api.tasks.board.getBoard({taskId});
      transitionId = board!.transitions.find(t => t.name === 'Start')!.id;
      const session = b.addWorkItemSession(task.id, 1).id;
      b.agentDoes(session, {
        type: 'event',
        event: 'move_refused',
        data: {
          transition: 'Start',
          from: 'Todo',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          action: 'questions_answered',
          message: 'Not answered yet: Q1.',
        },
      });
      return `/projects/${projectId}/tasks`;
    });

    await expect
      .poll(() => rowText('Stop test runs outliving the board'))
      .toBe(
        'LIN-1Stop test runs outliving the boardW1Not answered yet: Q1.0/1fixnow',
      );

    await backend.api.tasks.board.moveWorkItem({
      taskId,
      number: 1,
      transitionId,
    });

    await expect
      .poll(() => rowText('Stop test runs outliving the board'))
      .not.toContain('Not answered yet');
  });

  it('shows a question an agent asked on the turn it ended, while another agent works on', async () => {
    let taskId = '';
    const sessions: string[] = [];
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      taskId = (
        await seedTask(b, projectId, 'Google auth', {
          items: ['In progress', 'In progress'],
        })
      ).id;
      for (const number of [1, 2]) {
        const session = b.addWorkItemSession(taskId, number).id;
        b.setStatus(session, 'working');
        sessions.push(session);
      }
      return `/projects/${projectId}/tasks`;
    });
    await expect
      .poll(() => rowText('Google auth'))
      .toBe('LIN-1Google authW1Working0/2featnow');

    await backend.api.tasks.questions.askQuestion({
      taskId,
      text: 'Which Google scopes should it ask for?',
    });
    backend.setStatus(sessions[1]!, 'idle');

    await expect
      .poll(() => rowText('Google auth'))
      .toBe(
        'LIN-1Google authQ1Which Google scopes should it ask for?0/2featnow',
      );
  });

  it('moves a task to its new group as its work items move', async () => {
    let taskId = '';
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      taskId = (await seedTask(b, projectId, 'Google auth', {items: ['Todo']}))
        .id;
      return `/projects/${projectId}/tasks`;
    });
    await expect
      .element(main().getByRole('button', {name: 'Planning, 1'}))
      .toBeVisible();
    await expect
      .poll(() =>
        backend.calls.some(
          c =>
            c.path === 'tasks.board.watchBoard' &&
            (c.input as {taskId: string}).taskId === taskId,
        ),
      )
      .toBe(true);

    const board = await backend.api.tasks.board.getBoard({taskId});
    backend.changeWorkItem(taskId, 1, {
      columnId: board!.columns.find(c => c.name === 'In progress')!.id,
    });

    await expect
      .element(main().getByRole('button', {name: 'In progress, 1'}))
      .toBeVisible();
    await expect.poll(groups).toEqual(['In progress, 1']);
    expect(rows()).toEqual(['Google auth']);
  });

  it('filters by type and by status from the window bar, counting what it shows', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      await seedTask(b, projectId, 'Google auth', {items: ['In progress']});
      await seedTask(b, projectId, 'Stop moves running twice', {
        type: 'fix',
        items: ['approved'],
      });
      await seedTask(b, projectId, 'Stop test runs outliving the board', {
        type: 'fix',
        items: ['In progress'],
      });
      return `/projects/${projectId}/tasks`;
    });
    await expect.element(bar().getByText('3', {exact: true})).toBeVisible();

    await bar().getByRole('button', {name: /^Type/}).click();
    await page.getByRole('option', {name: 'fix'}).click();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(main().getByRole('link', {name: 'Google auth'}))
      .not.toBeInTheDocument();
    expect(rows()).toEqual([
      'Stop test runs outliving the board',
      'Stop moves running twice',
    ]);
    await expect.element(bar().getByText('2', {exact: true})).toBeVisible();
    await expect
      .element(bar().getByRole('button', {name: /^Type/}))
      .toHaveTextContent('Typefix');

    await bar()
      .getByRole('button', {name: /^Status/})
      .click();
    await page.getByRole('option', {name: 'Approved'}).click();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(
        main().getByRole('link', {name: 'Stop test runs outliving the board'}),
      )
      .not.toBeInTheDocument();
    expect(rows()).toEqual(['Stop moves running twice']);
    await expect.element(bar().getByText('1', {exact: true})).toBeVisible();
  });

  it('says so when no task matches the filters', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      await seedTask(b, projectId, 'Google auth');
      return `/projects/${projectId}/tasks`;
    });

    await bar().getByRole('button', {name: /^Type/}).click();
    await page.getByRole('option', {name: 'test'}).click();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(main().getByText('No tasks match these filters.'))
      .toBeVisible();
    await expect.poll(rows).toEqual([]);
  });

  it('opens a planned task at its plan, and a started one at its board', async () => {
    let projectId = '';
    const ids: Record<string, string> = {};
    const {history} = await renderAppAfter(async b => {
      projectId = withProject(b).projectId;
      ids['plan'] = (await seedTask(b, projectId, 'Workflow docs')).id;
      ids['board'] = (
        await seedTask(b, projectId, 'Google auth', {items: ['In progress']})
      ).id;
      return `/projects/${projectId}/tasks`;
    });

    await main().getByRole('link', {name: 'Workflow docs'}).click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${ids['plan']}/plan`);

    history.push(`/projects/${projectId}/tasks`);
    await main().getByRole('link', {name: 'Google auth'}).click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${ids['board']}/board`);
  });

  it('shows what a task is and the way to start one while the project has none', async () => {
    await renderApp('/', b => withProject(b));

    await expect
      .element(main().getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect
      .element(
        main().getByText(
          'A task is planned with Claude Code, then worked across its own board.',
        ),
      )
      .toBeVisible();
    await expect
      .element(main().getByText('“Plan a task for signing in with Google.”'))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    await expect
      .element(bar().getByRole('button', {name: /^Type/}))
      .not.toBeInTheDocument();

    await main().getByRole('button', {name: 'New task'}).click();

    await expect.element(dialog()).toBeVisible();
  });
});

describe('the New task dialog', () => {
  it('adds a task from the window bar, and it slides into Planning on the list behind', async () => {
    let projectId = '';
    let defaultId = '';
    const {backend, history} = await renderAppAfter(async b => {
      projectId = withProject(b).projectId;
      defaultId = b.workflows[0]!.id;
      await seedTask(b, projectId, 'Google auth', {items: ['In progress']});
      await seedTask(b, projectId, 'Workflow docs');
      return `/projects/${projectId}/tasks`;
    });

    await sidebar().getByRole('button', {name: 'New task'}).click();
    await expect
      .element(dialog().getByText('It becomes LIN-3, in its own worktree.'))
      .toBeVisible();
    await expect
      .element(dialog().getByRole('button', {name: 'Add task'}))
      .toBeDisabled();
    await expect
      .element(dialog().getByRole('radio', {name: 'feat'}))
      .toBeChecked();
    await expect
      .element(dialog().getByPlaceholder('What’s in it, and what isn’t'))
      .toBeVisible();
    await expect
      .element(dialog().getByText('Its board is copied from this workflow.'))
      .toBeVisible();
    await expect
      .element(dialog().getByRole('combobox', {name: 'Workflow'}))
      .toHaveTextContent('Default');

    await dialog().getByLabelText('Title').fill('Sign out from every device');
    await dialog().getByRole('radio', {name: 'fix'}).click();
    await dialog()
      .getByLabelText('Goal')
      .fill('  People can end every session they have, from any device. ');
    await dialog().getByLabelText('Scope').fill('Web sessions only');
    await dialog().getByRole('button', {name: 'Add task'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(
      backend.calls.find(c => c.path === 'tasks.createTask')?.input,
    ).toEqual({
      projectId,
      title: 'Sign out from every device',
      type: 'fix',
      goal: 'People can end every session they have, from any device.',
      scope: 'Web sessions only',
      workflowId: defaultId,
    });
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
    await expect
      .element(main().getByRole('button', {name: 'Planning, 2'}))
      .toBeVisible();
    expect(rows()).toEqual([
      'Google auth',
      'Sign out from every device',
      'Workflow docs',
    ]);
  });

  it('copies the new task’s board from the workflow picked', async () => {
    let reviewHeavy = '';
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      reviewHeavy = b.seedWorkflow('Review heavy').workflow.id;
      return `/projects/${projectId}/tasks`;
    });

    await sidebar().getByRole('button', {name: 'New task'}).click();
    await dialog().getByLabelText('Title').fill('Google auth');
    await dialog().getByRole('combobox', {name: 'Workflow'}).click();
    await page.getByRole('option', {name: 'Review heavy'}).click();
    await expect
      .element(dialog().getByRole('combobox', {name: 'Workflow'}))
      .toHaveTextContent('Review heavy');
    await dialog().getByRole('button', {name: 'Add task'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(
      backend.calls.find(c => c.path === 'tasks.createTask')?.input,
    ).toMatchObject({
      title: 'Google auth',
      type: 'feat',
      workflowId: reviewHeavy,
    });
    const [task] = backend.tasks;
    expect(backend.workflows.find(w => w.taskId === task!.id)?.name).toBe(
      'Review heavy',
    );
  });

  it('opens the new task’s plan when it is added from another page, with Enter', async () => {
    let projectId = '';
    const {backend, history} = await renderApp('/', b => {
      projectId = withProject(b).projectId;
    });
    history.push(`/projects/${projectId}/overview`);

    await page
      .getByRole('navigation', {name: 'linkhq pages'})
      .getByRole('button', {name: 'New task'})
      .click();
    await dialog().getByLabelText('Title').fill('Google auth');
    await userEvent.keyboard('{Enter}');

    await expect.element(dialog()).not.toBeInTheDocument();
    const [task] = backend.tasks;
    expect(task).toMatchObject({title: 'Google auth', type: 'feat'});
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${task!.id}/plan`);
  });

  it('says why the task can’t be made, and keeps the dialog open with what was typed', async () => {
    const {backend} = await renderApp('/', b => {
      b.addRepo('W:\\work\\fresh', []);
      b.addProject({
        name: 'fresh',
        path: 'W:\\work\\fresh',
        baseBranch: 'main',
      });
    });

    await sidebar('fresh').getByRole('button', {name: 'New task'}).click();
    await dialog().getByLabelText('Title').fill('First commit');
    await dialog().getByRole('button', {name: 'Add task'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent(
        'There is no branch "main" to make the task\'s worktree from. A new repo has none until its first commit.',
      );
    await expect
      .element(dialog().getByLabelText('Title'))
      .toHaveValue('First commit');
    expect(backend.tasks).toEqual([]);
  });

  it('closes on Esc, adding nothing, and opens empty again', async () => {
    const {backend} = await renderApp('/', b => withProject(b));

    await sidebar().getByRole('button', {name: 'New task'}).click();
    await dialog().getByLabelText('Title').fill('Half a thought');
    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).not.toBeInTheDocument();
    await sidebar().getByRole('button', {name: 'New task'}).click();
    await expect.element(dialog().getByLabelText('Title')).toHaveValue('');
    expect(backend.tasks).toEqual([]);
    expect(backend.calls.map(c => c.path)).not.toContain('tasks.createTask');
  });
});
