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
const INTO_DOING = 'Is it in…? moved to In progress';
const INTO_FINISHED = 'Is it in…? moved to Review or Done';
const INTO_DONE = 'Is it in…? moved to Done';
const TO_REVIEW = 'Move: this task to Review';
const DO_ITEMS = 'Send: “Do the work items of {task.key}.” → Build';
const CARRY_ON = 'Send: “Carry on with the rest of the work items.” → Build';
const BUILT = 'Agent finished: from Build';
const BLOCK = 'Block the move: “Finish first: {left}”';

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
    expect(
      canvas()
        .getByRole('group', {name: /: |\? /})
        .elements(),
    ).toHaveLength(
      backend.nodes.filter(n => n.workflowId === workflow.id).length,
    );
    for (const line of [
      INTO_DOING,
      DO_ITEMS,
      BUILT,
      TO_REVIEW,
      CARRY_ON,
      INTO_FINISHED,
      BLOCK,
      INTO_DONE,
    ]) {
      await expect.element(node(line)).toBeVisible();
    }
    await expect
      .element(canvas().getByRole('button', {name: 'Valid'}))
      .toBeVisible();
  });

  it('adds a node dragged from the palette where it is let go, on the grid, and picks it', async () => {
    const {backend} = await openEditor();

    await drag(palette().getByRole('button', {name: 'Has the tag…?'}), pane(), {
      targetPosition: {x: 900, y: 700},
    });

    await expect.element(inspector('Has the tag…?')).toBeVisible();
    const [added] = inputsOf(backend, 'workflows.nodes.addNode') as Array<{
      type: string;
      x: number;
      y: number;
    }>;
    expect(added!.type).toBe('has_tag');
    expect([added!.x % 12, added!.y % 12]).toEqual([0, 0]);
    await expect.element(node('Has the tag…? no tag yet')).toBeVisible();
  });

  it('adds a node from + Node, in the middle of the view', async () => {
    const {backend} = await openEditor();

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Room in the column?'}).click();

    await expect
      .element(node('Room in the column? no column yet has fewer than 3'))
      .toBeVisible();
    expect(inputsOf(backend, 'workflows.nodes.addNode')).toHaveLength(1);
    await expect.element(inspector('Room in the column?')).toBeVisible();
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
          fromPort: 'no',
          toNodeId: nodeOf('column_is', 3).id,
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

    await drag(node(INTO_DOING).getByTitle(WAY_OUT).first(), node(BUILT));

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
    const removed = [nodeOf('column_is', 3).id, nodeOf('session_finished').id];

    await node(INTO_DONE).click();
    await userEvent.keyboard('{Delete}');
    await expect.element(node(INTO_DONE)).not.toBeInTheDocument();
    await node(BUILT).click();
    await userEvent.keyboard('{Delete}');
    await expect.element(node(BUILT)).not.toBeInTheDocument();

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
    const {workflow, nodeOf} = defaultOf(backend);

    await node(INTO_DOING).click();
    const picked = inspector('Is it in…?');
    await expect
      .element(picked)
      .toMatchTextContent(
        /^Is it in…\?Where the task is, or is moving from or to: one of the columns you pick\./,
      );
    await picked.getByRole('radio', {name: 'Is in'}).click();
    await expect
      .element(node('Is it in…? in In progress').first())
      .toBeVisible();
    await picked.getByRole('checkbox', {name: 'Review'}).click();

    await expect
      .element(node('Is it in…? in In progress or Review'))
      .toBeVisible();
    const {id} = nodeOf('column_is', 0);
    const column = (name: string) =>
      backend.columns.find(
        c => c.workflowId === workflow.id && c.name === name,
      )!.id;
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {id, config: {which: 'in'}},
      {id, config: {columnIds: [column('In progress'), column('Review')]}},
    ]);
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

  it('shows who a Send goes to, its message with its blanks and no blocks, and where the task goes after', async () => {
    await openEditor();

    await node(DO_ITEMS).click();
    const send = inspector('Send');

    await expect
      .element(send.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect.element(send.getByText('Claude Code · auto')).toBeVisible();
    await expect
      .element(send.getByRole('textbox', {name: 'Message'}))
      .toHaveValue('Do the work items of {task.key}.');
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
      '{from}',
      '{to}',
      '{by}',
    ]);
    expect(send.getByRole('group', {name: 'Blocks'}).elements()).toEqual([]);
    await expect
      .element(send.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        'ThenNothing is wired after this Send: the task stays where it is while Build works.',
      );
  });

  it('starts a new Send with the first agent picked, needing only its message', async () => {
    const {backend} = await openEditor(async b => {
      await b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
      });
    });

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Send'}).click();
    const send = inspector('Send');
    await expect
      .element(send.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect.element(node('Send: to Build')).toBeVisible();
    await send
      .getByRole('textbox', {name: 'Message'})
      .fill('Look at {task.key}');
    await userEvent.tab();

    await expect
      .element(node('Send: “Look at {task.key}” → Build'))
      .toBeVisible();
    const {workflow} = defaultOf(backend);
    expect(backend.nodes.at(-1)).toMatchObject({
      type: 'send',
      config: {
        agentId: backend.agents.find(
          a => a.workflowId === workflow.id && a.name === 'Build',
        )!.id,
        text: 'Look at {task.key}',
      },
    });
  });

  it('says which work items are left when a move is blocked', async () => {
    await openEditor();

    await node(BLOCK).click();
    const block = inspector('Block the move');

    await expect
      .element(block.getByRole('textbox', {name: 'Why'}))
      .toHaveValue('Finish first: {left}');
    await expect
      .element(block.getByRole('button', {name: 'Put in {left}'}))
      .toBeVisible();
  });

  it('counts the problems, marks the node at fault, and shows it from the Problems panel', async () => {
    await openEditor();

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page.getByRole('menuitem', {name: 'Was it this agent?'}).click();
    await canvas().getByRole('button', {name: '1 problem'}).click();
    const problems = page.getByRole('complementary', {name: 'Problems'});
    const card = problems.getByRole('listitem', {
      name: 'Was it this agent? has no agent.',
    });
    await expect.element(card).toBeVisible();
    await expect
      .element(node('Was it this agent? no agent yet').getByRole('status'))
      .toHaveTextContent('Was it this agent? has no agent.');
    await card.getByRole('button', {name: 'Show it on the canvas'}).click();
    const check = inspector('Was it this agent?');
    await check.getByRole('checkbox', {name: 'Build'}).click();

    await expect.element(node('Was it this agent? Build')).toBeVisible();
    await expect
      .element(canvas().getByRole('button', {name: 'Valid'}))
      .toBeVisible();
  });

  it('adds a Start a new conversation for the first agent, and asks for one once that agent is gone', async () => {
    const {backend} = await openEditor(async b => {
      await b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
      });
    });
    const {workflow} = defaultOf(backend);
    const agentId = (name: string) =>
      backend.agents.find(a => a.workflowId === workflow.id && a.name === name)!
        .id;

    await toolbar().getByRole('button', {name: 'Node'}).click();
    await page
      .getByRole('menuitem', {name: 'Start a new conversation'})
      .click();
    await expect
      .element(node("Start a new conversation: Build's conversation"))
      .toBeVisible();
    const clear = inspector('Start a new conversation');
    await clear.getByRole('combobox', {name: 'Agent'}).click();
    await page.getByRole('option', {name: 'Reviewer'}).click();
    await expect
      .element(node("Start a new conversation: Reviewer's conversation"))
      .toBeVisible();
    expect(backend.nodes.find(n => n.type === 'clear_session')!.config).toEqual(
      {agentId: agentId('Reviewer')},
    );

    await tab('Agents').click();
    const agents = page.getByRole('list', {name: 'Agents'});
    await agents.getByRole('button', {name: 'Reviewer', exact: true}).hover();
    await page.getByRole('button', {name: "Reviewer's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove agent'}).click();
    await expect
      .element(agents.getByRole('button', {name: 'Reviewer', exact: true}))
      .not.toBeInTheDocument();
    await tab('Canvas').click();

    await canvas().getByRole('button', {name: '1 problem'}).click();
    await expect
      .element(
        page
          .getByRole('complementary', {name: 'Problems'})
          .getByRole('listitem', {
            name: 'Start a new conversation has no agent.',
          }),
      )
      .toHaveTextContent(
        'Start a new conversation has no agent.Pick the agent whose conversation it ends, or remove the node.Show it on the canvas',
      );
    await expect
      .element(
        node('Start a new conversation: no agent picked').getByRole('status'),
      )
      .toHaveTextContent('Pick an agent');
  });

  it('lists the columns, edits one in place, adds another, and moves Done to it', async () => {
    const {backend} = await openEditor();

    await tab('Columns').click();
    const columns = page.getByRole('list', {name: 'Columns'});
    const texts = () =>
      columns
        .getByRole('listitem')
        .elements()
        .map(r => r.textContent);
    expect(texts()).toEqual([
      'To donew tasks start here0 nodes',
      'In progressstarted2 nodes',
      'Reviewstarted2 nodes',
      'Donedone: moving a task here approves it2 nodes',
    ]);
    await columns.getByRole('button', {name: 'In progress'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Doing');
    await page.getByRole('button', {name: 'Save'}).click();
    await page.getByRole('button', {name: 'Add column'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Ship');
    await page.getByRole('radio', {name: 'indigo'}).click();
    await page.getByRole('checkbox', {name: /^Done/}).click();
    await page.getByRole('button', {name: 'Add column'}).click();

    await expect
      .poll(texts)
      .toEqual([
        'To donew tasks start here0 nodes',
        'Doingstarted2 nodes',
        'Reviewstarted2 nodes',
        'Donestarted2 nodes',
        'Shipdone: moving a task here approves it0 nodes',
      ]);
    const {workflow} = defaultOf(backend);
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
        workflowId: workflow.id,
        name: 'Ship',
        color: 'indigo',
        category: 'done',
      },
    ]);
    expect(
      backend.columns
        .filter(c => c.workflowId === workflow.id && c.category === 'done')
        .map(c => c.name),
    ).toEqual(['Ship']);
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
        'Donedone: moving a task here approves it2 nodes',
        'To donew tasks start here0 nodes',
        'In progressstarted2 nodes',
        'Reviewstarted2 nodes',
      ]);
    expect(inputsOf(backend, 'workflows.columns.moveColumn')).toEqual([
      {id: done.id, to: 1},
    ]);
  });

  it('lists the agents and adds one, told every block', async () => {
    const {backend} = await openEditor();

    await tab('Agents').click();
    const agents = page.getByRole('list', {name: 'Agents'});
    expect(
      agents
        .getByRole('listitem')
        .elements()
        .map(r => r.textContent),
    ).toEqual(['BuildClaude Code · auto3 nodes']);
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
        instructions: '{tukod}\n\n{project}\n\n{rules}\n\n{task}',
      },
    ]);
  });
});
