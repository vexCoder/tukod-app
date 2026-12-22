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
const INTO_DOING = 'Column is: moved to In progress';
const INTO_DONE = 'Column is: moved to Done';
const TO_REVIEW = 'Move: this task to Review';
const COMMENTED = 'On comment added: The person commented on a task.';
const PASS_COMMENT =
  "Send: {rules}, {task}, “The person commented on {task.key}: {comment}” → the column's agent";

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
  await expect.element(node(INTO_DOING)).toBeVisible();
  return app;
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
      .toMatchTextContent(/Defaultworkflow · used by no projects/);
    await expect.element(tab('Canvas')).toHaveAttribute('aria-checked', 'true');
    const {workflow} = defaultOf(backend);
    expect(canvas().getByRole('group', {name: /: /}).elements()).toHaveLength(
      backend.nodes.filter(n => n.workflowId === workflow.id).length,
    );
    for (const line of [INTO_DOING, TO_REVIEW, INTO_DONE, COMMENTED]) {
      await expect.element(node(line)).toBeVisible();
    }
    await expect.element(node(PASS_COMMENT)).toBeVisible();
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

    await drag(node(INTO_DOING).getByTitle(WAY_OUT).last(), node(INTO_DONE));

    await expect
      .poll(() => inputsOf(backend, 'workflows.wires.addWire'))
      .toEqual([
        {
          workflowId: defaultOf(backend).workflow.id,
          fromNodeId: nodeOf('column_is', 0).id,
          fromPort: 'false',
          toNodeId: nodeOf('column_is', 1).id,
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

    await drag(node(INTO_DOING).getByTitle(WAY_OUT).first(), node(COMMENTED));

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

  it('removes a picked node with Delete, an event as any other', async () => {
    const {backend} = await openEditor();
    const {nodeOf} = defaultOf(backend);
    const removed = [nodeOf('column_is', 1).id, nodeOf('comment_added').id];

    await node(INTO_DONE).click();
    await userEvent.keyboard('{Delete}');
    await expect.element(node(INTO_DONE)).not.toBeInTheDocument();
    await node(COMMENTED).click();
    await userEvent.keyboard('{Delete}');
    await expect.element(node(COMMENTED)).not.toBeInTheDocument();

    expect(inputsOf(backend, 'workflows.nodes.removeNode')).toEqual(
      removed.map(id => ({id})),
    );
  });

  it('removes a picked wire with Delete', async () => {
    const {backend} = await openEditor();
    const {workflow, nodeOf} = defaultOf(backend);
    const wire = backend.wires.find(
      w =>
        w.workflowId === workflow.id &&
        w.fromNodeId === nodeOf('task_moved').id,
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
        /^Column isWhere the task is, or is moving from or to\./,
      );
    await picked.getByRole('radio', {name: 'Is in'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.nodes.updateNode'))
      .toEqual([{id: nodeOf('column_is', 0).id, config: {which: 'in'}}]);
    await expect.element(node('Column is: in In progress')).toBeVisible();
  });

  it('says how many projects run on a saved workflow', async () => {
    await openEditor(b => {
      for (const name of ['tukod', 'linkhq', 'notes']) withProject(b, name);
    });

    await expect
      .element(bar())
      .toMatchTextContent(/Defaultworkflow · used by 3 projects/);
  });

  it('duplicates a saved workflow and opens the copy', async () => {
    const {backend, history} = await openEditor();

    await toolbar().getByRole('button', {name: 'Duplicate'}).click();

    await expect
      .element(bar())
      .toMatchTextContent(/Default copyworkflow · used by no projects/);
    const copy = backend.workflows.find(w => w.name === 'Default copy')!;
    expect(inputsOf(backend, 'workflows.duplicateWorkflow')).toEqual([
      {id: defaultOf(backend).workflow.id},
    ]);
    expect(history.location.pathname).toBe(`/workflows/${copy.id}`);
    await expect
      .element(sidebar().getByRole('link', {name: /^Default copy/}))
      .toBeVisible();
    await expect.element(node(INTO_DOING)).toBeVisible();
  });

  it('shows the agent that does the work items, its message with its blanks, and the message as written', async () => {
    const {backend} = await openEditor();

    await canvas()
      .getByRole('group', {name: /^Do work items: the four blocks, /})
      .click();
    const work = inspector('Do work items');

    await expect
      .element(work.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect.element(work.getByText('Claude Code · auto')).toBeVisible();
    const blanks = work
      .getByRole('group', {name: 'Blanks'})
      .getByRole('button')
      .elements()
      .map(b => b.textContent);
    expect(blanks.slice(0, 2)).toEqual(['{item.number}', '{item.title}']);
    expect(blanks.slice(-2)).toEqual(['{project.key}', '{project.name}']);
    expect(
      work
        .getByRole('group', {name: 'Blocks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['{project}', '{rules}', '{task}', '{item}']);
    await expect
      .element(work.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        'ThenOnce all its work items are done, the task goes on along its arrow to Move.',
      );
    const preview = work.getByRole('group', {name: 'Preview · as written'});
    await expect
      .element(preview.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        'tukod · alwaysAdded when the agent starts on a task.',
      );
    await expect
      .element(preview.getByRole('region', {name: 'This message'}))
      .toMatchTextContent(
        'This message{project} {rules} {task} {item} Do W{item.number}, "{item.title}", and nothing else',
      );
    await expect
      .element(preview.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(
        `Build · Role## Your role as Build ${
          backend.agents.find(a => a.name === 'Build')!.instructions
        }`,
      );
  });

  it('sends to the column’s agent, or to one picked: no work item to fill in, but the comment', async () => {
    const {backend} = await openEditor();
    const {workflow, nodeOf} = defaultOf(backend);
    const build = backend.agents.find(a => a.workflowId === workflow.id)!;

    await node(PASS_COMMENT).click();
    const send = inspector('Send');
    await expect
      .element(send.getByRole('radio', {name: 'The column’s agent'}))
      .toHaveAttribute('aria-checked', 'true');
    expect(send.getByRole('combobox', {name: 'Agent'}).elements()).toEqual([]);
    expect(
      send
        .getByRole('group', {name: 'Blocks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['{project}', '{rules}', '{task}']);
    expect(
      send
        .getByRole('group', {name: 'Blanks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual([
      '{task.key}',
      '{task.title}',
      '{task.type}',
      '{task.slug}',
      '{project.key}',
      '{project.name}',
      '{comment}',
    ]);

    await send.getByRole('radio', {name: 'An agent'}).click();
    await send.getByRole('combobox', {name: 'Agent'}).click();
    await page.getByRole('option', {name: 'Build'}).click();

    const {id} = nodeOf('send', 1);
    await expect
      .poll(() => inputsOf(backend, 'workflows.nodes.updateNode'))
      .toEqual([
        {id, config: {to: 'agent'}},
        {id, config: {agentId: build.id}},
      ]);
    await expect
      .element(node(PASS_COMMENT.replace("the column's agent", 'Build')))
      .toBeVisible();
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
        "Ends an agent's conversation, so the next Send to it starts a new one. What it said stays in the task's activity.",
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

  it('lists the columns with who gets their comments, edits one in place and adds another', async () => {
    const {backend} = await openEditor();

    await tab('Columns').click();
    const columns = page.getByRole('list', {name: 'Columns'});
    expect(
      columns
        .getByRole('listitem')
        .elements()
        .map(r => r.textContent),
    ).toEqual([
      'To donew tasks land hereBuild0 nodes',
      'In progressstartedBuild1 node',
      'ReviewstartedBuild1 node',
      'Donedone: moving a task here approves itBuild1 node',
    ]);
    await columns.getByRole('button', {name: 'In progress'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Doing');
    await page.getByRole('combobox', {name: 'Comments go to'}).click();
    await page.getByRole('option', {name: 'No agent'}).click();
    await page.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('button', {name: 'Add column'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Ship');
    await page.getByRole('radio', {name: 'indigo'}).click();
    await page.getByRole('button', {name: 'Add column'}).click();

    await expect
      .element(columns.getByRole('listitem').last())
      .toMatchTextContent(/^ShipstartedBuild0 nodes$/);
    await expect
      .element(columns.getByRole('listitem').nth(1))
      .toHaveTextContent('Doingstartedno agent1 node');
    const {workflow} = defaultOf(backend);
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: expect.any(String),
        name: 'Doing',
        color: 'amber',
        agentId: null,
        category: 'started',
      },
    ]);
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toEqual([
      {
        workflowId: workflow.id,
        name: 'Ship',
        color: 'indigo',
        // Its comments go to the workflow's first agent until you pick.
        agentId: backend.agents.find(a => a.workflowId === workflow.id)!.id,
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
        'Donedone: moving a task here approves itBuild1 node',
        'To donew tasks land hereBuild0 nodes',
        'In progressstartedBuild1 node',
        'ReviewstartedBuild1 node',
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
    ).toEqual(['BuildClaude Code · auto2 nodes']);
    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Reviewer');
    await page.getByRole('combobox', {name: 'Mode'}).click();
    await page.getByRole('option', {name: 'Plan', exact: true}).click();
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect
      .element(agents.getByRole('listitem').last())
      .toMatchTextContent(/^ReviewerClaude Code · plan0 nodes$/);
    expect(inputsOf(backend, 'workflows.agents.addAgent')).toEqual([
      {
        workflowId: defaultOf(backend).workflow.id,
        name: 'Reviewer',
        agent: 'claude-code',
        mode: 'plan',
        model: null,
        effort: null,
        autoCompact: null,
        instructions: '',
      },
    ]);
  });
});
