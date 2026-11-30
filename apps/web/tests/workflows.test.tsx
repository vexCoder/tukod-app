import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent, type Locator} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: the canvas shows the Default workflow at life size.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const sidebar = () => page.getByRole('navigation', {name: 'Workflows pages'});
const canvas = () => page.getByRole('region', {name: 'Canvas'});
const toolbar = () => canvas().getByRole('toolbar', {name: 'Workflow'});
const card = (name: string) => canvas().getByRole('group', {name, exact: true});
const pill = (name: string) =>
  canvas().getByRole('button', {name, exact: true});
const inspector = (title: string) =>
  page.getByRole('complementary', {name: title, exact: true});
const field = (within: Locator, label: string) =>
  within.getByRole('region', {name: label, exact: true});

/** The saved Default workflow the backend starts with, and its columns by name. */
function defaultOf(backend: FakeBackend) {
  const workflow = backend.workflows.find(w => w.name === 'Default')!;
  const column = (name: string) =>
    backend.columns.find(c => c.workflowId === workflow.id && c.name === name)!;
  const transition = (name: string) =>
    backend.transitions.find(
      t => t.workflowId === workflow.id && t.name === name,
    )!;
  return {workflow, column, transition};
}

/** The inputs of every call to this procedure, in order. */
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** The editor, on the first saved workflow, once `seed` has filled the backend. */
async function openEditor(
  seed?: (backend: FakeBackend) => Promise<unknown> | void,
) {
  const app = await renderAppAfter(async b => {
    await seed?.(b);
    return '/workflows';
  });
  await expect.element(card('Todo')).toBeVisible();
  return app;
}

/** A project with the task `Google auth`, whose board is a copy of Default. */
async function withTask(backend: FakeBackend) {
  const {projectId} = withProject(backend);
  const task = await backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  const board = backend.workflows.find(w => w.taskId === task.id)!;
  return {task, board};
}

/** Drags from one place to another, with the pointer moving between. */
async function drag(
  from: Locator,
  to: Locator,
  options: {targetPosition?: {x: number; y: number}} = {},
) {
  await userEvent.dragAndDrop(from, to, {...options, steps: 50});
}

describe('the workflows sidebar', () => {
  it('lists the saved workflows and the active tasks’ boards, each with its columns, and opens the first', async () => {
    const {backend, history} = await openEditor(async b => {
      const {task} = await withTask(b);
      const old = await b.api.tasks.createTask({
        projectId: task.projectId,
        title: 'Old idea',
        type: 'chore',
      });
      await b.api.tasks.cancelTask({id: old.id});
      await b.api.workflows.createWorkflow({name: 'Review heavy'});
    });
    const {workflow} = defaultOf(backend);

    expect(history.location.pathname).toBe(`/workflows/${workflow.id}`);
    await expect
      .element(sidebar().getByRole('link', {name: 'Default, 4'}))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(sidebar().getByRole('link', {name: 'Review heavy, 0'}))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}))
      .toBeVisible();
    // A cancelled task's board isn't one to change.
    await expect
      .element(sidebar().getByRole('link', {name: /^LIN-2/}))
      .not.toBeInTheDocument();
    await expect
      .element(sidebar().getByRole('button', {name: 'Saved'}))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('button', {name: 'Task boards'}))
      .toBeVisible();
  });
});

describe('the workflow editor', () => {
  it('shows the workflow’s columns and transitions on the canvas, at life size, with nothing picked', async () => {
    await openEditor(async b => {
      const {transition} = defaultOf(b);
      await b.api.workflows.transitions.updateTransition({
        id: transition('Finish').id,
        before: [{type: 'run_check', command: null}],
      });
      await b.api.workflows.transitions.updateTransition({
        id: transition('Approve').id,
        after: [{type: 'approve'}],
      });
    });

    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Default'}))
      .toBeVisible();
    await expect.element(page.getByText('saved workflow')).toBeVisible();
    for (const name of ['Todo', 'In progress', 'Review', 'Done']) {
      await expect.element(card(name)).toBeVisible();
    }
    await expect
      .element(
        card('In progress').getByRole('img', {name: 'An agent works it'}),
      )
      .toBeVisible();
    await expect
      .element(card('Todo').getByRole('img', {name: 'You work it'}))
      .toBeVisible();
    for (const name of [
      'Start',
      'Finish, 1 check',
      'Approve, approves',
      'Changes requested, What to fix',
    ]) {
      await expect.element(pill(name)).toHaveAttribute('aria-pressed', 'false');
    }
    await expect
      .element(
        page.getByText(
          'Drag from a handle to another column to add a transition',
        ),
      )
      .toBeVisible();
    await expect
      .element(canvas().getByRole('toolbar', {name: 'Zoom'}))
      .toHaveTextContent('100%');
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
  });

  it('opens with the columns where the design has them, still in view once one is picked', async () => {
    await openEditor(async b => {
      const {column} = defaultOf(b);
      // The design's layout, three in a row and Done under Review, kept
      // somewhere else on the canvas.
      const at = {
        Todo: [200, -100],
        'In progress': [460, -100],
        Review: [720, -100],
      };
      for (const [name, [x, y]] of Object.entries(at)) {
        await b.api.workflows.columns.updateColumn({id: column(name).id, x, y});
      }
      await b.api.workflows.columns.updateColumn({
        id: column('Done').id,
        x: 720,
        y: 180,
      });
    });
    const offset = (name: string) => {
      const area = canvas().element().getBoundingClientRect();
      const box = card(name).element().getBoundingClientRect();
      return {
        left: box.left - area.left,
        top: box.top - area.top,
        right: area.right - box.right,
      };
    };

    // The page area is 12 shorter under the 48 top line, and the workflow
    // stays centred in it, so it sits 6 higher than the design's 220.
    await expect.poll(() => offset('Todo')).toMatchObject({left: 40, top: 214});
    await card('Review').click();
    await expect.element(inspector('Review')).toBeVisible();

    // The canvas is the design's 812 wide beside the inspector, and Done
    // keeps its 102 from the right edge.
    expect(canvas().element().getBoundingClientRect().width).toBe(812);
    // 6 higher than the design's 500, as Todo is, under the 48 top line.
    expect(offset('Done')).toEqual({left: 560, top: 494, right: 102});
  });

  it('draws its dots behind the columns, closer as it zooms out (React Bits’ Dot Grid)', async () => {
    await openEditor();
    const dots = canvas()
      .element()
      .querySelector<HTMLCanvasElement>('canvas[data-dot-grid]')!;
    expect(dots.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(dots).zIndex).toBe('-1');
    // Dots run along every 12th row at life size: the most lit of 24 rows.
    const ratio = window.devicePixelRatio || 1;
    await expect.poll(() => dots.width).toBeGreaterThan(0);
    const row = () => {
      for (let y = 0; y < 24; y += 1) {
        const {data} = dots
          .getContext('2d')!
          .getImageData(0, Math.round((300 + y) * ratio), dots.width, 1);
        let lit = 0;
        for (let at = 3; at < data.length; at += 4) if (data[at]! > 0) lit += 1;
        if (lit > 0) return lit;
      }
      return 0;
    };
    await expect.poll(row).toBeGreaterThan(0);
    const before = row();

    const zoom = canvas().getByRole('toolbar', {name: 'Zoom'});
    await zoom.getByRole('button', {name: 'Zoom out'}).click();

    await expect.poll(row).toBeGreaterThan(before);
  });

  it('zooms in and out, and fits the workflow again', async () => {
    await openEditor();
    const zoom = canvas().getByRole('toolbar', {name: 'Zoom'});

    await zoom.getByRole('button', {name: 'Zoom in'}).click();
    await expect.element(zoom).toHaveTextContent('120%');
    await zoom.getByRole('button', {name: 'Zoom out'}).click();
    await zoom.getByRole('button', {name: 'Zoom out'}).click();
    await expect.element(zoom).toHaveTextContent('83%');
    await zoom.getByRole('button', {name: 'Zoom out'}).click();
    await canvas().getByRole('button', {name: 'Fit'}).click();

    await expect.element(zoom).toHaveTextContent('100%');
    // Back where it opened: the first column 40px in from the left.
    await expect
      .poll(
        () =>
          card('Todo').element().getBoundingClientRect().left -
          canvas().element().getBoundingClientRect().left,
      )
      .toBe(40);
  });
});

describe('a column in the inspector', () => {
  it('shows the picked column field by field', async () => {
    await openEditor();

    await card('In progress').click();

    const panel = inspector('In progress');
    await expect
      .element(panel.getByRole('radio', {name: 'amber'}))
      .toBeChecked();
    await expect.element(panel.getByText('amber', {exact: true})).toBeVisible();
    await expect
      .element(panel.getByRole('radio', {name: 'Claude Code'}))
      .toBeChecked();
    await expect
      .element(panel.getByRole('radio', {name: 'Started'}))
      .toBeChecked();
    await expect
      .element(panel.getByRole('textbox', {name: 'Prompt'}))
      .toHaveValue('Do this work item.');
    await expect
      .element(panel.getByRole('textbox', {name: 'Prompt'}))
      .toHaveAccessibleDescription(
        'Sent to Claude Code each time a work item comes in',
      );
    await expect
      .element(
        panel.getByRole('checkbox', {name: 'Edit code and run commands'}),
      )
      .toBeChecked();
    await expect
      .element(field(panel, 'Claude Code can'))
      .toHaveTextContent(
        'Claude Code canEdit code and run commandsOff, it can only read',
      );
    await expect
      .element(panel.getByRole('radio', {name: /The work item’s own session/}))
      .toBeChecked();
    await expect
      .element(field(panel, 'When a work item arrives'))
      .toHaveTextContent(
        'When a work item arrivesNothing yetApprove, or tell the agent',
      );
    await expect
      .element(field(panel, 'When it leaves'))
      .toHaveTextContent(
        'When it leavesNothing yet. A check here can keep the work item from leaving.Run a check, approve, or tell the agentFill-ins, in a check’s command or what you tell the agent: {project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug} {counter}',
      );
    await expect
      .element(field(panel, 'Ways out'))
      .toHaveTextContent('Ways outFinishReviewwhen Claude Code finishes');
  });

  it('saves each change at once, and shows it on the canvas', async () => {
    const {backend} = await openEditor();
    const doing = defaultOf(backend).column('In progress');

    await card('In progress').click();
    const panel = () => page.getByRole('complementary');
    await panel().getByRole('radio', {name: 'teal'}).click();
    await panel().getByRole('radio', {name: 'Done'}).click();
    await panel().getByRole('textbox', {name: 'Prompt'}).fill('Build it.');
    await panel()
      .getByRole('checkbox', {name: 'Edit code and run commands'})
      .click();
    await panel()
      .getByRole('radio', {name: 'A new one each time it comes in'})
      .click();
    await panel().getByRole('textbox', {name: 'Name'}).fill(' Building ');
    await userEvent.keyboard('{Enter}');
    await expect.element(card('Building')).toBeVisible();
    await panel().getByRole('radio', {name: 'You'}).click();

    await expect
      .element(panel().getByRole('textbox', {name: 'Prompt'}))
      .not.toBeInTheDocument();
    await expect
      .element(card('Building').getByRole('img', {name: 'You work it'}))
      .toBeVisible();
    await expect.element(inspector('Building')).toBeVisible();
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {id: doing.id, color: 'teal'},
      {id: doing.id, category: 'done'},
      {id: doing.id, prompt: 'Build it.'},
      {id: doing.id, canEdit: false},
      {id: doing.id, session: 'each_time'},
      {id: doing.id, name: ' Building '},
      {id: doing.id, kind: 'manual'},
    ]);
    expect(defaultOf(backend).column('Building')).toMatchObject({
      color: 'teal',
      category: 'done',
      prompt: 'Build it.',
      canEdit: false,
      session: 'each_time',
      kind: 'manual',
    });
  });

  it('refuses a blank name, saying why, and keeps the one it had', async () => {
    const {backend} = await openEditor();

    await card('Review').click();
    await inspector('Review').getByRole('textbox', {name: 'Name'}).fill('  ');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(inspector('Review').getByRole('alert'))
      .toHaveTextContent('A column needs a name.');
    await expect.element(card('Review')).toBeVisible();
    expect(defaultOf(backend).column('Review')).toBeDefined();
  });

  it('adds what runs as a work item arrives and leaves, in order, and takes one out', async () => {
    const {backend} = await openEditor();
    const review = defaultOf(backend).column('Review');

    await card('Review').click();
    const panel = inspector('Review');
    const arrives = field(panel, 'When a work item arrives');
    await arrives
      .getByRole('button', {name: 'Approve, or tell the agent'})
      .click();
    await arrives.getByRole('radio', {name: 'Tell the agent'}).click();
    await expect
      .element(arrives.getByRole('button', {name: 'Add'}))
      .toBeDisabled();
    await arrives
      .getByRole('textbox', {name: 'What to tell the agent'})
      .fill(' Read the diff first. ');
    await arrives.getByRole('button', {name: 'Add'}).click();
    await expect
      .element(arrives.getByRole('listitem'))
      .toHaveTextContent('Tell the agent: Read the diff first.');

    const leaves = field(panel, 'When it leaves');
    await leaves
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await expect
      .element(leaves.getByRole('radio', {name: 'Run a check'}))
      .toBeChecked();
    await leaves.getByRole('textbox', {name: 'Command'}).fill('vp test');
    await leaves.getByRole('button', {name: 'Add'}).click();
    await leaves
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await leaves.getByRole('radio', {name: 'Approve'}).click();
    await leaves.getByRole('button', {name: 'Add'}).click();
    await expect
      .element(leaves.getByRole('listitem').nth(1))
      .toHaveTextContent('Approve');
    await leaves.getByRole('button', {name: 'Remove Run vp test'}).click();

    await expect
      .element(leaves.getByRole('listitem'))
      .toHaveTextContent('Approve');
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: review.id,
        onEnter: [{type: 'send_prompt', text: 'Read the diff first.'}],
      },
      {id: review.id, onLeave: [{type: 'run_check', command: 'vp test'}]},
      {
        id: review.id,
        onLeave: [{type: 'run_check', command: 'vp test'}, {type: 'approve'}],
      },
      {id: review.id, onLeave: [{type: 'approve'}]},
    ]);
  });

  it('lists the column’s ways out, and opens one', async () => {
    await openEditor();

    await card('Review').click();
    const waysOut = field(inspector('Review'), 'Ways out');
    await expect
      .element(waysOut)
      .toHaveTextContent(
        'Ways outApproveDonewhen you move itChanges requestedIn progresswhen you move it',
      );
    await waysOut.getByRole('button', {name: /^Approve/}).click();

    // Its name is its title, typed in place, over where it goes.
    await expect
      .element(inspector('Approve').getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Approve');
    await expect
      .element(inspector('Approve'))
      .toMatchTextContent(/^ReviewDoneMoved by/);
    await expect
      .element(pill('Approve'))
      .toHaveAttribute('aria-pressed', 'true');
  });
});

describe('a transition in the inspector', () => {
  it('shows the transition picked by its pill, field by field, in place of a picked column', async () => {
    await openEditor();
    await card('Review').click();
    await expect.element(inspector('Review')).toBeVisible();

    await pill('Changes requested, What to fix').click();

    const panel = inspector('Changes requested');
    await expect
      .element(pill('Changes requested, What to fix'))
      .toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(panel.getByText('Review', {exact: true}))
      .toBeVisible();
    await expect
      .element(panel.getByText('In progress', {exact: true}))
      .toBeVisible();
    await expect.element(panel.getByRole('radio', {name: 'You'})).toBeChecked();
    await expect
      .element(panel.getByRole('textbox', {name: 'Its prompt'}))
      .toHaveValue('Fix what the review found.');
    await expect
      .element(panel.getByRole('textbox', {name: 'Its prompt'}))
      .toHaveAccessibleDescription(
        'Added to In progress’s prompt when a work item comes back this way',
      );
    await expect
      .element(panel.getByRole('textbox', {name: 'Asks when you move it'}))
      .toHaveValue('What to fix');
    await expect
      .element(panel.getByRole('textbox', {name: 'Asks when you move it'}))
      .toHaveAccessibleDescription('Leave it empty to move without asking');
    await expect
      .element(field(panel, 'Checks before it'))
      .toHaveTextContent(
        'Checks before itNone. A failing check stops the move.Run a checkFill-ins, in a check’s command or what you tell the agent: {project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug} {counter}',
      );
    await expect
      .element(field(panel, 'After it'))
      .toHaveTextContent('After itNothing yetApprove, or tell the agent');
  });

  it('saves each change at once, and shows it on its pill', async () => {
    const {backend} = await openEditor();
    const back = defaultOf(backend).transition('Changes requested');

    await pill('Changes requested, What to fix').click();
    const panel = () => page.getByRole('complementary');
    await panel()
      .getByRole('textbox', {name: 'Its prompt'})
      .fill('Fix what the review found, then run the tests.');
    await panel()
      .getByRole('textbox', {name: 'Asks when you move it'})
      .fill('');
    await panel().getByRole('textbox', {name: 'Name'}).click();
    await expect.element(pill('Changes requested')).toBeVisible();
    const checks = field(panel(), 'Checks before it');
    await checks.getByRole('button', {name: 'Run a check'}).click();
    await checks.getByRole('radio', {name: 'Its test cases passed'}).click();
    await checks.getByRole('button', {name: 'Add'}).click();
    await expect.element(pill('Changes requested, 1 check')).toBeVisible();
    await panel().getByRole('textbox', {name: 'Name'}).fill('Send back');
    await userEvent.keyboard('{Enter}');
    await expect.element(pill('Send back, 1 check')).toBeVisible();
    await panel().getByRole('radio', {name: 'Itself'}).click();

    await expect
      .element(panel().getByRole('textbox', {name: 'Asks when you move it'}))
      .not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.transitions.updateTransition')).toEqual(
      [
        {id: back.id, prompt: 'Fix what the review found, then run the tests.'},
        {id: back.id, formLabel: ''},
        {id: back.id, before: [{type: 'test_cases_passed'}]},
        {id: back.id, name: 'Send back'},
        {id: back.id, trigger: 'auto'},
      ],
    );
    expect(defaultOf(backend).transition('Send back')).toMatchObject({
      prompt: 'Fix what the review found, then run the tests.',
      formLabel: null,
      before: [{type: 'test_cases_passed'}],
      trigger: 'auto',
    });
  });
});

describe('changing the canvas', () => {
  it('adds a column right of the others, picked for you to name', async () => {
    const {backend} = await openEditor();
    const {workflow} = defaultOf(backend);

    await toolbar().getByRole('button', {name: 'Column'}).click();

    await expect.element(card('New column')).toBeVisible();
    const name = inspector('New column').getByRole('textbox', {name: 'Name'});
    await expect.element(name).toHaveFocus();
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toEqual([
      {workflowId: workflow.id, name: 'New column', x: 1120, y: 0},
    ]);
    await name.fill('QA');
    await userEvent.keyboard('{Enter}');
    await expect.element(card('QA')).toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'Default, 5'}))
      .toBeVisible();
  });

  it('removes the picked column with its transitions', async () => {
    const {backend} = await openEditor();
    const {workflow} = defaultOf(backend);

    await card('Review').click();
    await inspector('Review')
      .getByRole('button', {name: 'Remove Review'})
      .click();

    await expect.element(card('Review')).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
    await expect.element(pill('Start')).toBeVisible();
    for (const name of [
      'Finish',
      'Approve',
      'Changes requested, What to fix',
    ]) {
      await expect.element(pill(name)).not.toBeInTheDocument();
    }
    expect(
      backend.transitions
        .filter(t => t.workflowId === workflow.id)
        .map(t => t.name),
    ).toEqual(['Start']);
    await expect
      .element(sidebar().getByRole('link', {name: 'Default, 3'}))
      .toBeVisible();
  });

  it('removes the picked transition', async () => {
    const {backend} = await openEditor();
    const {workflow} = defaultOf(backend);

    await pill('Approve').click();
    await inspector('Approve')
      .getByRole('button', {name: 'Remove Approve'})
      .click();

    await expect.element(pill('Approve')).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
    expect(
      backend.transitions
        .filter(t => t.workflowId === workflow.id)
        .map(t => t.name),
    ).toEqual(['Start', 'Finish', 'Changes requested']);
  });

  it('adds a transition drawn from a handle to another column, named after it, and picks it', async () => {
    const {backend} = await openEditor();
    const {workflow, column} = defaultOf(backend);

    await drag(
      card('In progress')
        .getByTitle('Drag to another column to add a transition')
        .last(),
      card('Done'),
    );

    await expect.element(pill('Done')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(inspector('Done').getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Done');
    await expect
      .element(inspector('Done'))
      .toMatchTextContent(/^In progressDoneMoved by/);
    expect(inputsOf(backend, 'workflows.transitions.addTransition')).toEqual([
      {
        workflowId: workflow.id,
        fromColumnId: column('In progress').id,
        toColumnId: column('Done').id,
      },
    ]);
  });

  it('takes only one transition each way between two columns', async () => {
    const {backend} = await openEditor();

    await drag(
      card('Todo')
        .getByTitle('Drag to another column to add a transition')
        .last(),
      card('In progress'),
    );

    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.transitions.addTransition')).toEqual(
      [],
    );
  });

  it('moves a column where it is let go, settled on the 20px grid', async () => {
    const {backend} = await openEditor();
    const done = defaultOf(backend).column('Done');
    const at = card('Done').element().getBoundingClientRect();
    const area = canvas().element().getBoundingClientRect();

    await drag(card('Done'), canvas(), {
      targetPosition: {
        x: at.left - area.left + at.width / 2 + 102,
        y: at.top - area.top + at.height / 2 + 184,
      },
    });

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([{id: done.id, x: 940, y: 180}]);
    await expect
      .poll(() => {
        const now = card('Done').element().getBoundingClientRect();
        return [now.left - at.left, now.top - at.top];
      })
      .toEqual([100, 180]);
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
  });

  it('moves the picked column with the arrow keys', async () => {
    const {backend} = await openEditor();
    const done = defaultOf(backend).column('Done');

    await card('Done').click();
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([{id: done.id, x: 840, y: 20}]);
  });
});

describe('the workflows themselves', () => {
  it('makes a new workflow and opens it, empty', async () => {
    const {backend, history} = await openEditor();

    await sidebar().getByRole('button', {name: 'New workflow'}).click();
    const dialog = page.getByRole('dialog', {name: 'New workflow'});
    await dialog.getByRole('textbox', {name: 'Name'}).fill(' Review heavy ');
    await dialog.getByRole('button', {name: 'Add workflow'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    const made = backend.workflows.find(w => w.name === 'Review heavy');
    expect(made).toMatchObject({taskId: null});
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${made!.id}`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Review heavy'}))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'Review heavy, 0'}))
      .toHaveAttribute('aria-current', 'page');
    await expect.element(canvas().getByRole('group')).not.toBeInTheDocument();
  });

  it('refuses a workflow with no name, saying why, and keeps asking', async () => {
    const {backend} = await openEditor();

    await sidebar().getByRole('button', {name: 'New workflow'}).click();
    const dialog = page.getByRole('dialog', {name: 'New workflow'});
    await dialog.getByRole('button', {name: 'Add workflow'}).click();

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('A workflow needs a name.');
    expect(backend.workflows.map(w => w.name)).toEqual(['Default']);
  });

  it('renames the workflow', async () => {
    const {backend} = await openEditor();

    await toolbar().getByRole('button', {name: 'Rename'}).click();
    const dialog = page.getByRole('dialog', {name: 'Rename workflow'});
    await expect
      .element(dialog.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Default');
    await dialog.getByRole('textbox', {name: 'Name'}).fill('Standard');
    await dialog.getByRole('button', {name: 'Rename'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Standard'}))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'Standard, 4'}))
      .toBeVisible();
    expect(backend.workflows.map(w => w.name)).toEqual(['Standard']);
  });

  it('removes the workflow once you say so, and opens the next one', async () => {
    const {backend, history} = await openEditor(async b => {
      await b.api.workflows.createWorkflow({name: 'Review heavy'});
    });
    const {workflow} = defaultOf(backend);
    const next = backend.workflows.find(w => w.name === 'Review heavy')!;

    await toolbar().getByRole('button', {name: 'Remove'}).click();
    const ask = page.getByRole('alertdialog', {name: 'Remove Default?'});
    await expect
      .element(ask)
      .toHaveTextContent(
        'Remove Default?Its columns and transitions go with it. Task boards made from it keep their own copies.Keep itEscRemove workflowEnter',
      );
    await ask.getByRole('button', {name: 'Keep it'}).click();
    await expect.element(ask).not.toBeInTheDocument();
    expect(backend.workflows).toHaveLength(2);
    await toolbar().getByRole('button', {name: 'Remove'}).click();
    await page
      .getByRole('alertdialog', {name: 'Remove Default?'})
      .getByRole('button', {name: 'Remove workflow'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${next.id}`);
    await expect
      .element(sidebar().getByRole('link', {name: /^Default/}))
      .not.toBeInTheDocument();
    expect(backend.workflows.map(w => w.name)).toEqual(['Review heavy']);
    expect(backend.columns.filter(c => c.workflowId === workflow.id)).toEqual(
      [],
    );
  });
});

describe('a task’s board', () => {
  it('opens from the sidebar, named for its task, and saves as a workflow in place of renaming or removing', async () => {
    const {backend, history} = await openEditor(withTask);
    const board = backend.workflows.find(w => w.taskId !== null)!;

    await sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${board.id}`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'LIN-1 Google auth'}))
      .toBeVisible();
    await expect
      .element(page.getByText('this task’s board, copied from Default'))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}))
      .toHaveAttribute('aria-current', 'page');
    expect(
      toolbar()
        .getByRole('button')
        .elements()
        .map(button => button.textContent),
    ).toEqual(['Column', 'Save as workflow']);
  });

  it('changes the board alone, leaving the workflow it was copied from as it was', async () => {
    const {backend} = await openEditor(withTask);
    const board = backend.workflows.find(w => w.taskId !== null)!;
    const boardColumn = (name: string) =>
      backend.columns.find(c => c.workflowId === board.id && c.name === name)!;

    await sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}).click();
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'LIN-1 Google auth'}))
      .toBeVisible();
    await card('Review').click();
    await inspector('Review').getByRole('radio', {name: 'pink'}).click();
    await toolbar().getByRole('button', {name: 'Column'}).click();

    await expect.element(card('New column')).toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'LIN-1 Google auth, 5'}))
      .toBeVisible();
    await expect
      .element(sidebar().getByRole('link', {name: 'Default, 4'}))
      .toBeVisible();
    expect(boardColumn('Review').color).toBe('pink');
    expect(defaultOf(backend).column('Review').color).toBe('indigo');
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toMatchObject([
      {workflowId: board.id},
    ]);
  });

  it('keeps a column with work items in it, saying why', async () => {
    const {backend} = await openEditor(async b => {
      const {task} = await withTask(b);
      await b.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Sign in with Google',
      });
    });

    await sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}).click();
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'LIN-1 Google auth'}))
      .toBeVisible();
    await card('Todo').click();
    await inspector('Todo').getByRole('button', {name: 'Remove Todo'}).click();

    await expect
      .element(inspector('Todo').getByRole('alert'))
      .toHaveTextContent(
        'Work items are in that column. Move them out before removing it.',
      );
    await expect.element(card('Todo')).toBeVisible();
    expect(backend.columns.filter(c => c.name === 'Todo')).toHaveLength(2);
  });

  it('saves the board as a new workflow, and opens it', async () => {
    const {backend, history} = await openEditor(withTask);
    const task = backend.tasks[0]!;

    await sidebar().getByRole('link', {name: 'LIN-1 Google auth, 4'}).click();
    await page.getByRole('button', {name: 'Save as workflow'}).click();
    const dialog = page.getByRole('dialog', {name: 'Save as workflow'});
    await dialog.getByRole('textbox', {name: 'Name'}).fill('Auth flow');
    await dialog.getByRole('button', {name: 'Save workflow'}).click();

    const made = backend.workflows.find(w => w.name === 'Auth flow');
    expect(inputsOf(backend, 'tasks.board.saveAsWorkflow')).toEqual([
      {taskId: task.id, name: 'Auth flow'},
    ]);
    expect(made).toMatchObject({taskId: null});
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${made!.id}`);
    await expect
      .element(sidebar().getByRole('link', {name: 'Auth flow, 4'}))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Auth flow'}))
      .toBeVisible();
  });
});
