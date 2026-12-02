import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent, type Locator} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const sidebar = () => page.getByRole('navigation', {name: 'Workflows pages'});
const palette = () => sidebar().getByRole('region', {name: 'Nodes'});
const bar = () => page.getByRole('banner');
const canvas = () => page.getByRole('region', {name: 'Canvas'});
const toolbar = () => canvas().getByRole('toolbar', {name: 'Workflow'});
const node = (label: string) =>
  canvas().getByRole('group', {name: label, exact: true});
const inspector = (title: string) =>
  page.getByRole('complementary', {name: title, exact: true});
const tab = (name: string) => page.getByRole('radio', {name, exact: true});
const WAY_OUT = 'Drag onto another node to wire it';

/** The Default workflow's nodes, by the line each shows. */
const START = 'Start: each item in To do';
const INTO_DOING = 'Column is: moved to In progress';
const IN_DOING = 'Column is: in In progress';
const DO_IT_PREFIX = 'Send: the four blocks, “Do W{item.number}';
const FINISHED = 'On session finished: any agent';

/** The saved Default workflow the backend starts with. */
function defaultOf(backend: FakeBackend) {
  const workflow = backend.workflows.find(w => w.name === 'Default')!;
  const nodeOf = (type: string, at = 0) =>
    backend.nodes.filter(n => n.workflowId === workflow.id && n.type === type)[
      at
    ]!;
  return {workflow, nodeOf};
}

/** The inputs of every call to this procedure, in order. */
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** The editor on a workflow, once `seed` has filled the backend: the first saved one, unless it says. */
async function openEditor(
  seed?: (backend: FakeBackend) => Promise<string | void> | string | void,
) {
  const app = await renderAppAfter(
    async b => (await seed?.(b)) ?? '/workflows',
  );
  await expect.element(node(START)).toBeVisible();
  return app;
}

/** A project with the task `Google auth` and a work item, whose board is a copy of Default. */
async function withTask(backend: FakeBackend) {
  const {projectId} = withProject(backend);
  const task = await backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  await backend.api.tasks.workItems.addWorkItem({
    taskId: task.id,
    title: 'Users table',
  });
  const board = backend.workflows.find(w => w.taskId === task.id)!;
  const nodeOf = (type: string, at = 0) =>
    backend.nodes.filter(n => n.workflowId === board.id && n.type === type)[
      at
    ]!;
  return {task, board, nodeOf};
}

/** Drags from one place to another, with the pointer moving between. */
async function drag(
  from: Locator,
  to: Locator,
  options: {targetPosition?: {x: number; y: number}} = {},
) {
  await userEvent.dragAndDrop(from, to, {...options, steps: 30});
}

/** The pane under the nodes, where a node is dropped. */
const pane = () =>
  page.elementLocator(document.querySelector('.react-flow__pane')!);

describe('the workflow editor', () => {
  it('opens the first workflow on its canvas: its name, its tabs, its nodes, and Valid', async () => {
    const {backend} = await openEditor();

    await expect
      .element(bar())
      .toMatchTextContent(/Defaultworkflow · used by no tasks/);
    await expect.element(tab('Canvas')).toHaveAttribute('aria-checked', 'true');
    const {workflow} = defaultOf(backend);
    expect(canvas().getByRole('group', {name: /: /}).elements()).toHaveLength(
      backend.nodes.filter(n => n.workflowId === workflow.id).length,
    );
    await expect.element(node(INTO_DOING)).toBeVisible();
    await expect
      .element(node(START).getByRole('img', {name: 'Always on the canvas'}))
      .toBeVisible();
    await expect
      .element(canvas().getByRole('button', {name: 'Valid'}))
      .toBeVisible();
  });

  it('adds a node dragged from the palette where it is let go, on the grid, and picks it', async () => {
    const {backend} = await openEditor();

    await drag(palette().getByRole('button', {name: 'Has tag'}), pane(), {
      targetPosition: {x: 900, y: 700},
    });

    await expect.element(inspector('Has tag')).toBeVisible();
    const [added] = inputsOf(backend, 'workflows.nodes.addNode') as Array<{
      type: string;
      x: number;
      y: number;
    }>;
    expect(added!.type).toBe('has_tag');
    expect([added!.x % 12, added!.y % 12]).toEqual([0, 0]);
    await expect.element(node('Has tag: no tag yet')).toBeVisible();
  });

  it('adds a node from + Node, in the middle of the view', async () => {
    const {backend} = await openEditor();

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Refuse'}).click();

    await expect.element(node('Refuse: no reason yet')).toBeVisible();
    expect(inputsOf(backend, 'workflows.nodes.addNode')).toHaveLength(1);
    await expect.element(inspector('Refuse')).toBeVisible();
  });

  it('wires a way out to another node, drawing the wire', async () => {
    const {backend} = await openEditor();
    const {nodeOf} = defaultOf(backend);
    const before = canvas()
      .element()
      .querySelectorAll('.react-flow__edge-wire').length;

    await drag(node(IN_DOING).getByTitle(WAY_OUT).last(), node(INTO_DOING));

    await expect
      .poll(() => inputsOf(backend, 'workflows.wires.addWire'))
      .toEqual([
        {
          workflowId: defaultOf(backend).workflow.id,
          fromNodeId: nodeOf('column_is', 1).id,
          fromPort: 'false',
          toNodeId: nodeOf('column_is', 0).id,
        },
      ]);
    await expect
      .poll(
        () =>
          canvas().element().querySelectorAll('.react-flow__edge-wire').length,
      )
      .toBe(before + 1);
  });

  it('says why a wire into an event is refused, and draws none', async () => {
    const {backend} = await openEditor();
    const before = canvas()
      .element()
      .querySelectorAll('.react-flow__edge-wire').length;

    await drag(node(INTO_DOING).getByTitle(WAY_OUT).first(), node(FINISHED));

    await expect
      .element(
        canvas().getByText(
          'Nothing is wired into an event: it starts a chain.',
        ),
      )
      .toBeVisible();
    expect(inputsOf(backend, 'workflows.wires.addWire')).toHaveLength(1);
    expect(
      canvas().element().querySelectorAll('.react-flow__edge-wire'),
    ).toHaveLength(before);
  });

  it('removes a picked node with Delete, and never Start', async () => {
    const {backend} = await openEditor();
    const inDoing = defaultOf(backend).nodeOf('column_is', 1).id;

    await node(IN_DOING).click();
    await userEvent.keyboard('{Delete}');
    await expect.element(node(IN_DOING)).not.toBeInTheDocument();
    await node(START).click();
    await userEvent.keyboard('{Delete}');

    expect(inputsOf(backend, 'workflows.nodes.removeNode')).toEqual([
      {id: inDoing},
    ]);
    await expect.element(node(START)).toBeVisible();
  });

  it('removes a picked wire with Delete', async () => {
    const {backend} = await openEditor();
    const {workflow, nodeOf} = defaultOf(backend);
    const wire = backend.wires.find(
      w => w.workflowId === workflow.id && w.fromNodeId === nodeOf('start').id,
    )!;

    await page
      .elementLocator(
        canvas()
          .element()
          .querySelector(
            `[data-id="${wire.id}"] .react-flow__edge-interaction`,
          )!,
      )
      .click({force: true});
    await userEvent.keyboard('{Delete}');

    await expect
      .poll(() => inputsOf(backend, 'workflows.wires.removeWire'))
      .toEqual([{id: wire.id}]);
    await expect
      .poll(() => canvas().element().querySelector(`[data-id="${wire.id}"]`))
      .toBeNull();
  });

  it('shows a picked node’s settings and saves each change, its line following', async () => {
    const {backend} = await openEditor();
    const {nodeOf} = defaultOf(backend);

    await node(INTO_DOING).click();
    const picked = inspector('Column is');
    await expect
      .element(picked)
      .toMatchTextContent(
        /^Column isWhere the work item is, or is moving from or to\./,
      );
    await picked.getByRole('radio', {name: 'Is in'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.nodes.updateNode'))
      .toEqual([{id: nodeOf('column_is', 0).id, config: {which: 'in'}}]);
    await expect
      .element(canvas().getByRole('group', {name: IN_DOING}).first())
      .toBeVisible();
  });

  it('says how many tasks a saved workflow is used by', async () => {
    await openEditor(async b => {
      const {projectId} = withProject(b);
      for (const title of ['Google auth', 'Billing', 'Search']) {
        await b.api.tasks.createTask({projectId, title, type: 'feat'});
      }
    });

    await expect
      .element(bar())
      .toMatchTextContent(/Defaultworkflow · used by 3 tasks/);
  });

  it('duplicates a saved workflow and opens the copy', async () => {
    const {backend, history} = await openEditor();

    await toolbar().getByRole('button', {name: 'Duplicate'}).click();

    await expect
      .element(bar())
      .toMatchTextContent(/Default copyworkflow · used by no tasks/);
    const copy = backend.workflows.find(w => w.name === 'Default copy')!;
    expect(inputsOf(backend, 'workflows.duplicateWorkflow')).toEqual([
      {id: defaultOf(backend).workflow.id},
    ]);
    expect(history.location.pathname).toBe(`/workflows/${copy.id}`);
    await expect
      .element(sidebar().getByRole('link', {name: /^Default copy/}))
      .toBeVisible();
    await expect.element(node(START)).toBeVisible();
    expect(copy.copiedFromId).toBe(defaultOf(backend).workflow.id);
  });

  it('shows a Send’s agent, its message with its blanks, and the message as written', async () => {
    await openEditor();

    await canvas()
      .getByRole('group', {
        name: new RegExp(`^${DO_IT_PREFIX.replace(/[{}.]/g, '\\$&')}`),
      })
      .first()
      .click();
    const send = inspector('Send');

    await expect
      .element(send.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect
      .element(send)
      .toMatchTextContent('Claude Code · auto · one per item');
    const blanks = send
      .getByRole('group', {name: 'Blanks'})
      .getByRole('button')
      .elements()
      .map(b => b.textContent);
    expect(blanks.slice(0, 2)).toEqual(['{item.number}', '{item.title}']);
    expect(blanks.slice(-3)).toEqual(['{from}', '{to}', '{by}']);
    expect(
      send
        .getByRole('group', {name: 'Blocks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['{project}', '{rules}', '{task}', '{item}']);
    const preview = send.getByRole('group', {name: 'Preview · as written'});
    await expect
      .element(preview.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        'tukod · alwaysAdded when the agent starts on a work item. Follow one on a task’s board to see it.',
      );
    await expect
      .element(preview.getByRole('region', {name: 'This message'}))
      .toMatchTextContent(
        'This message{project} {rules} {task} {item} Do W{item.number}, "{item.title}": make the change in your folder',
      );
    await expect
      .element(preview.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(
        "Build · Role## Your role as Build You build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.",
      );
  });

  it('counts the problems, marks the node at fault, and shows it from the Problems panel', async () => {
    await openEditor();

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Send'}).click();
    await canvas().getByRole('button', {name: '1 problem'}).click();
    const problems = page.getByRole('complementary', {name: 'Problems'});
    await expect
      .element(problems.getByRole('listitem', {name: 'Send has no agent.'}))
      .toBeVisible();
    await expect
      .element(node('Send: to no agent yet').getByRole('status'))
      .toHaveTextContent('Send has no agent.');
    await problems
      .getByRole('listitem', {name: 'Send has no agent.'})
      .getByRole('button', {name: 'Show it on the canvas'})
      .click();

    await expect.element(inspector('Send')).toBeVisible();
  });

  it('adds a Clear session, asks for its agent until one is picked, then names whose conversation it ends', async () => {
    const {backend} = await openEditor();

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Clear session'}).click();
    await canvas().getByRole('button', {name: '1 problem'}).click();
    const problems = page.getByRole('complementary', {name: 'Problems'});
    const card = problems.getByRole('listitem', {
      name: 'Clear session has no agent.',
    });
    await expect
      .element(card)
      .toHaveTextContent(
        'Clear session has no agent.Pick the agent whose conversation it ends, or remove the node.Show it on the canvas',
      );
    await expect
      .element(node('Clear session: no agent picked').getByRole('status'))
      .toHaveTextContent('Pick an agent');
    await card.getByRole('button', {name: 'Show it on the canvas'}).click();
    const clear = inspector('Clear session');
    await expect
      .element(clear)
      .toMatchTextContent(
        "Ends an agent's conversation, so the next Send to it starts a new one. What it said stays in the item's activity.",
      );
    await clear.getByRole('combobox', {name: 'Agent'}).click();
    await page.getByRole('option', {name: 'Build'}).click();

    await expect
      .element(node("Clear session: Build's conversation"))
      .toBeVisible();
    await expect
      .element(canvas().getByRole('button', {name: 'Valid'}))
      .toBeVisible();
    const {workflow} = defaultOf(backend);
    expect(
      backend.nodes.find(
        n => n.workflowId === workflow.id && n.type === 'clear_session',
      )?.config,
    ).toEqual({
      agentId: backend.agents.find(
        a => a.workflowId === workflow.id && a.name === 'Build',
      )!.id,
    });
  });

  it('lists the columns, edits one in place and adds another', async () => {
    const {backend} = await openEditor();

    await tab('Columns').click();
    const columns = page.getByRole('list', {name: 'Columns'});
    expect(
      columns
        .getByRole('listitem')
        .elements()
        .map(r => r.textContent),
    ).toEqual([
      'To donew items land here1 node',
      'In progressstarted3 nodes',
      'Donedone: items here are finished2 nodes',
    ]);
    await columns.getByRole('button', {name: 'In progress'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Doing');
    await page.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('button', {name: 'Add column'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Review');
    await page.getByRole('radio', {name: 'indigo'}).click();
    await page.getByRole('button', {name: 'Add column'}).click();

    await expect
      .element(columns.getByRole('listitem').last())
      .toMatchTextContent(/^Reviewstarted/);
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: expect.any(String),
        name: 'Doing',
        color: 'amber',
        category: 'started',
      },
    ]);
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toEqual([
      {
        workflowId: defaultOf(backend).workflow.id,
        name: 'Review',
        color: 'indigo',
        category: 'started',
      },
    ]);
  });

  it('drags a column into order by its grip', async () => {
    const {backend} = await openEditor();
    const done = backend.columns.find(
      c => c.workflowId === defaultOf(backend).workflow.id && c.name === 'Done',
    )!;

    await tab('Columns').click();
    const columns = page.getByRole('list', {name: 'Columns'});
    await columns.getByRole('button', {name: 'Done', exact: true}).hover();
    await drag(
      columns.getByRole('button', {name: 'Move Done'}),
      columns.getByRole('button', {name: 'To do', exact: true}),
    );

    await expect
      .poll(() =>
        columns
          .getByRole('listitem')
          .elements()
          .map(r => r.textContent),
      )
      .toEqual([
        'Donedone: items here are finished2 nodes',
        'To donew items land here1 node',
        'In progressstarted3 nodes',
      ]);
    expect(inputsOf(backend, 'workflows.columns.moveColumn')).toEqual([
      {id: done.id, to: 1},
    ]);
  });

  it('lists the named agents and adds one', async () => {
    const {backend} = await openEditor();

    await tab('Agents').click();
    const agents = page.getByRole('list', {name: 'Agents'});
    expect(
      agents
        .getByRole('listitem')
        .elements()
        .map(r => r.textContent),
    ).toEqual(['BuildClaude Code · auto · one per item3 Sends']);
    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Reviewer');
    await page.getByRole('radio', {name: 'per task'}).click();
    await page.getByRole('radio', {name: 'Plan'}).click();
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect
      .element(agents.getByRole('listitem').last())
      .toMatchTextContent(/^ReviewerClaude Code · plan · one per task0 Sends/);
    expect(inputsOf(backend, 'workflows.agents.addAgent')).toEqual([
      {
        workflowId: defaultOf(backend).workflow.id,
        name: 'Reviewer',
        agent: 'claude-code',
        scope: 'task',
        mode: 'plan',
        model: null,
        effort: null,
        instructions: '',
        forkFromAgentId: null,
      },
    ]);
  });
});

describe('following a work item on a task’s board', () => {
  it('lights up its path, tags where it is, and shows its run', async () => {
    await openEditor(async b => {
      const {task, board, nodeOf} = await withTask(b);
      const doIt = nodeOf('send', 0);
      b.workflowRan(task.id, 1, 'item_moved', [
        nodeOf('item_moved').id,
        nodeOf('column_is').id,
        doIt.id,
      ]);
      const build = b.workflowSent(task.id, 1, doIt.id, 'Do W1');
      b.setStatus(build.id, 'working');
      // The board names the saved workflow it was copied from as it is now.
      await b.api.workflows.renameWorkflow({
        id: board.copiedFromId!,
        name: 'Main',
      });
      return `/workflows/${board.id}?follow=1`;
    });

    await expect
      .element(bar().getByRole('combobox', {name: 'Follow a work item'}))
      .toHaveTextContent('FollowingW1Users table');
    await expect.element(bar()).toMatchTextContent(/board · copied from Main/);
    const here = canvas()
      .getByRole('group', {name: /^Send: the four blocks, “Do W/})
      .first();
    await expect
      .element(here.getByRole('status'))
      .toHaveTextContent('W1 is here · Build is working');
    const faded = (label: string) =>
      node(label)
        .element()
        .querySelector('[data-kind]')!
        .hasAttribute('data-faded');
    await expect.poll(() => faded(START)).toBe(true);
    expect(faded(INTO_DOING)).toBe(false);
    const run = page.getByRole('complementary', {name: 'W1 Users table'});
    await expect
      .element(run)
      .toMatchTextContent(
        /Next: when Build finishes, On session finished → Column is: In progress → Move → Done\.$/,
      );
  });

  it('previews what a Send and its agent tell the followed work item', async () => {
    let key = '';
    await openEditor(async b => {
      const {task, board} = await withTask(b);
      key = (await b.api.tasks.getTask({id: task.id}))!.key;
      return `/workflows/${board.id}?follow=1`;
    });

    await canvas()
      .getByRole('group', {name: /^Send: the four blocks, “Do W/})
      .first()
      .click();
    const preview = inspector('Send').getByRole('group', {
      name: 'Preview · as W1 gets it',
    });
    await expect
      .element(preview.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        `tukod · alwaysYou are Build, an agent in tukod, on ${key}.`,
      );
    await expect
      .element(preview.getByRole('region', {name: 'This message'}))
      .toMatchTextContent(
        `This message# Project: linkhq # Rules of linkhq # Task ${key}: Google auth # W1 of ${key} Title: Users table Do W1, "Users table": make the change in your folder`,
      );
    await expect
      .element(preview.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(
        "Build · Role## Your role as Build You build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.",
      );
    await tab('Agents').click();
    await page
      .getByRole('list', {name: 'Agents'})
      .getByRole('button', {name: 'Build', exact: true})
      .click();
    await page
      .getByRole('button', {
        name: 'Preview · what Build starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        `tukod · alwaysYou are Build, an agent in tukod, on ${key}.`,
      );
  });

  it('asks whether a stopped loop goes on, and keeps going', async () => {
    const {backend} = await openEditor(async b => {
      const {task, board, nodeOf} = await withTask(b);
      const doIt = nodeOf('send', 0);
      for (let round = 0; round < 5; round += 1)
        b.workflowSent(task.id, 1, doIt.id, `Do W1, round ${round + 1}`);
      b.stopLoop(task.id, 1, doIt.id, 5);
      return `/workflows/${board.id}?follow=1`;
    });

    const stop = page.getByRole('region', {name: 'Stopped after 5 rounds'});
    await expect
      .element(stop)
      .toMatchTextContent(
        /Build has been sent W1 5 times without you stepping in\. It's held in To do\. Keep going\?/,
      );
    await expect
      .element(
        canvas()
          .getByRole('group', {name: /^Send: the four blocks, “Do W/})
          .first()
          .getByRole('status'),
      )
      .toHaveTextContent('Stopped after 5 rounds');
    await stop.getByRole('button', {name: 'Keep going'}).click();

    const {task} = {task: backend.tasks[0]!};
    expect(inputsOf(backend, 'tasks.board.keepGoing')).toEqual([
      {taskId: task.id, number: 1},
    ]);
    await expect.element(stop).not.toBeInTheDocument();
  });
});
