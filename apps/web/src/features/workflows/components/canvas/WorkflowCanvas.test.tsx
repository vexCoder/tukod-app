import {NODE_DRAG_TYPE} from '@tukod/ui';
import {ReactFlowProvider} from '@xyflow/react';
import {useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent, type Locator} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {RefusedWire, Workflow} from '@/lib/api';
import {
  agent,
  column,
  node,
  TYPES,
  wire,
  workflow,
} from '../../testing/fixtures';
import type {Point} from '../../utils/geometry';
import {type Connection, type Picked, WorkflowCanvas} from './WorkflowCanvas';
import {WAY_OUT_TITLE} from './NodeView';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [agent('build', {name: 'Build'})],
  nodes: [
    node('created', 'task_created', {}, {x: 0, y: 0}),
    node('moved', 'task_moved', {}, {x: 0, y: 144}),
    node(
      'into',
      'column_is',
      {columnIds: ['done'], which: 'to'},
      {x: 264, y: 144},
    ),
    node(
      'send',
      'send',
      {agentId: 'build', text: 'Hand it over'},
      {x: 528, y: 144},
    ),
    node('finished', 'session_finished', {}, {x: 0, y: 324}),
  ],
  wires: [wire('w1', 'moved', 'into'), wire('w2', 'into', 'send', 'done')],
});

const CREATED = 'On task created: A task is made.';
const INTO = 'Which column? the one it moved to: Done';
const SEND = 'Send: “Hand it over” → Build';
const FINISHED = 'On agent finished: any agent';
const card = (label: string) =>
  page.getByRole('group', {name: label, exact: true});
const pane = () =>
  page.elementLocator(document.querySelector('.react-flow__pane')!);
const wireLine = (id: string) =>
  page.elementLocator(
    document.querySelector(`[data-id="${id}"] .react-flow__edge-interaction`)!,
  );
const picked = () => page.getByRole('status', {name: 'Picked'});

/** The canvas with what it picks kept, as the editor keeps it. */
function Canvas(props: {
  whole: Workflow;
  refused: readonly RefusedWire[];
  on: {
    move: (id: string, at: Point) => void;
    connect: (c: Connection) => void;
    drop: (type: string, at: Point) => void;
    remove: (p: NonNullable<Picked>) => void;
  };
}) {
  const [chosen, setChosen] = useState<Picked>(null);
  return (
    <ReactFlowProvider>
      <output aria-label="Picked">{JSON.stringify(chosen)}</output>
      <div
        draggable
        data-testid="palette"
        onDragStart={e => e.dataTransfer.setData(NODE_DRAG_TYPE, 'has_label')}
        className="h-20 w-80"
      >
        Has label
      </div>
      <div style={{width: 1200, height: 700}}>
        <WorkflowCanvas
          whole={props.whole}
          types={TYPES}
          problems={[]}
          refused={props.refused}
          picked={chosen}
          onPick={setChosen}
          onMove={props.on.move}
          onConnect={props.on.connect}
          onDrop={props.on.drop}
          onRemove={props.on.remove}
        />
      </div>
    </ReactFlowProvider>
  );
}

async function renderCanvas(
  given: Workflow = whole,
  refused: readonly RefusedWire[] = [],
) {
  const on = {
    move: vi.fn<(id: string, at: Point) => void>(),
    connect: vi.fn<(c: Connection) => void>(),
    drop: vi.fn<(type: string, at: Point) => void>(),
    remove: vi.fn<(p: NonNullable<Picked>) => void>(),
  };
  const screen = await render(
    <Canvas whole={given} refused={refused} on={on} />,
  );
  await expect.element(card(CREATED)).toBeVisible();
  return {on, screen};
}

/** The middle of an element, for a mouse event there. */
function middleOf(element: Element) {
  const {left, top, width, height} = element.getBoundingClientRect();
  return {
    bubbles: true,
    clientX: left + width / 2,
    clientY: top + height / 2,
  };
}

/** Starts a wire at a way out and holds it over a node; let go with what it gives back. */
function hold(way: Locator, over: Locator) {
  way
    .element()
    .dispatchEvent(
      new MouseEvent('mousedown', {...middleOf(way.element()), button: 0}),
    );
  const at = middleOf(over.element());
  const move = () => document.dispatchEvent(new MouseEvent('mousemove', at));
  // The first starts it, past the pixel a click may slip.
  move();
  move();
  return () => document.dispatchEvent(new MouseEvent('mouseup', at));
}

async function drag(
  from: Locator,
  to: Locator,
  options: {targetPosition?: {x: number; y: number}} = {},
) {
  await userEvent.dragAndDrop(from, to, {...options, steps: 30});
}

describe('WorkflowCanvas', () => {
  it('opens fitted to the graph, its leftmost node 40 in from the left', async () => {
    // Left where the canvas wouldn't show it first.
    await renderCanvas({
      ...whole,
      nodes: whole.nodes.map(n => ({...n, x: n.x + 300, y: n.y - 200})),
    });

    await expect
      .poll(
        () =>
          card(CREATED).element().getBoundingClientRect().left -
          document.querySelector('.react-flow')!.getBoundingClientRect().left,
      )
      .toBe(40);
  });

  it('picks a node clicked, and nothing once the canvas itself is clicked', async () => {
    await renderCanvas();

    await card(INTO).click();
    await expect
      .element(picked())
      .toHaveTextContent(JSON.stringify({kind: 'node', id: 'into'}));
    await pane().click({position: {x: 1100, y: 650}});

    await expect.element(picked()).toHaveTextContent('null');
  });

  it.each([
    {first: CREATED, second: INTO, id: 'into'},
    {first: INTO, second: CREATED, id: 'created'},
  ])(
    'picks $second clicked straight after $first',
    async ({first, second, id}) => {
      await renderCanvas();

      await card(first).click();
      await expect.element(picked()).not.toHaveTextContent('null');
      await card(second).click();

      await expect
        .element(picked())
        .toHaveTextContent(JSON.stringify({kind: 'node', id}));
    },
  );

  it('picks a wire clicked straight after a node', async () => {
    await renderCanvas();

    await card(INTO).click();
    await expect.element(picked()).not.toHaveTextContent('null');
    await wireLine('w1').click({force: true});

    await expect
      .element(picked())
      .toHaveTextContent(JSON.stringify({kind: 'wire', id: 'w1'}));
  });

  it('moves a node where it is let go, settled on the 12px grid', async () => {
    const {on} = await renderCanvas();
    const at = card(SEND).element().getBoundingClientRect();
    const area = document.querySelector('.react-flow')!.getBoundingClientRect();

    // From its middle, 50 right and 31 down.
    await drag(card(SEND), pane(), {
      targetPosition: {
        x: at.left - area.left + at.width / 2 + 50,
        y: at.top - area.top + at.height / 2 + 31,
      },
    });

    await expect.poll(() => on.move.mock.calls.length).toBe(1);
    const [id, to] = on.move.mock.calls[0]!;
    expect(id).toBe('send');
    expect([to.x % 12, to.y % 12]).toEqual([0, 0]);
    expect(to.x).toBeGreaterThan(528);
  });

  it('moves the picked node a grid step with each arrow key', async () => {
    const {on} = await renderCanvas();

    await card(SEND).click();
    await userEvent.keyboard('{ArrowRight}');

    await expect
      .poll(() => on.move.mock.calls)
      .toEqual([['send', {x: 540, y: 144}]]);
  });

  it('wires a switch’s ways out onto another node', async () => {
    const {on} = await renderCanvas();

    expect(
      card(INTO)
        .getByText(/^(Done|Else)$/)
        .elements()
        .map(way => way.textContent),
    ).toEqual(['Done', 'Else']);
    await drag(card(INTO).getByTitle(WAY_OUT_TITLE).last(), card(SEND));
    await drag(
      card('On task moved: A task moved to another column.').getByTitle(
        WAY_OUT_TITLE,
      ),
      card(SEND),
    );

    await expect
      .poll(() => on.connect.mock.calls)
      .toEqual([
        [{from: 'into', port: 'other', to: 'send'}],
        [{from: 'moved', port: 'out', to: 'send'}],
      ]);
  });

  it('lets a wire be dropped on an event, for the API to say why not', async () => {
    const {on} = await renderCanvas();

    await drag(card(INTO).getByTitle(WAY_OUT_TITLE).first(), card(FINISHED));

    await expect
      .poll(() => on.connect.mock.calls)
      .toEqual([[{from: 'into', port: 'done', to: 'finished'}]]);
  });

  it('fades the nodes a pulled wire can’t go to, and says why on the one it is over', async () => {
    const why = 'Which column? needs a task move.';
    await renderCanvas(whole, [
      {fromNodeId: 'finished', toNodeId: 'into', message: why},
      {fromNodeId: 'finished', toNodeId: 'moved', message: 'An event.'},
    ]);
    const faded = () =>
      [...document.querySelectorAll('[data-faded]')].map(
        n => n.closest('.react-flow__node')?.getAttribute('data-id') ?? '',
      );
    const way = card(FINISHED).getByTitle(WAY_OUT_TITLE);
    expect(faded()).toEqual([]);

    const letGo = hold(way, card(INTO));

    await expect.poll(faded).toEqual(['moved']);
    await expect.element(card(INTO).getByText(why)).toBeVisible();
    await expect
      .element(card(INTO).element().querySelector<HTMLElement>('[data-kind]')!)
      .toHaveAttribute('data-mark', 'problem');
    letGo();
    await expect.poll(faded).toEqual([]);
    await expect.element(card(INTO).getByText(why)).not.toBeInTheDocument();
  });

  it('draws a wire that can’t work red', async () => {
    await renderCanvas(whole, [
      {fromNodeId: 'moved', toNodeId: 'into', message: 'No.'},
    ]);
    const red = (id: string) =>
      document
        .querySelector(`[data-id="${id}"] path`)!
        .classList.contains('stroke-failed');

    expect([red('w1'), red('w2')]).toEqual([true, false]);
  });

  it('adds a node dragged in from the palette where it is let go, on the grid', async () => {
    const {on} = await renderCanvas();

    await drag(page.getByTestId('palette'), pane(), {
      targetPosition: {x: 700, y: 520},
    });

    await expect.poll(() => on.drop.mock.calls.length).toBe(1);
    const [type, at] = on.drop.mock.calls[0]!;
    expect(type).toBe('has_label');
    expect([at.x % 12, at.y % 12]).toEqual([0, 0]);
  });

  it.each([
    {name: CREATED, id: 'created'},
    {name: INTO, id: 'into'},
  ])('removes $name, picked, with Delete', async ({name, id}) => {
    const {on} = await renderCanvas();

    await card(name).click();
    await userEvent.keyboard('{Delete}');

    await expect
      .poll(() => on.remove.mock.calls)
      .toEqual([[{kind: 'node', id}]]);
  });

  it('removes the picked wire with Backspace', async () => {
    const {on} = await renderCanvas();

    await wireLine('w1').click({force: true});
    await userEvent.keyboard('{Backspace}');

    await expect
      .poll(() => on.remove.mock.calls)
      .toEqual([[{kind: 'wire', id: 'w1'}]]);
  });

  it('draws the dashed lines of what is picked only: a Send to the events its agent fires', async () => {
    await renderCanvas();
    const lines = () =>
      [...document.querySelectorAll('[data-id^="fires:"]')].map(line => [
        line.getAttribute('data-id'),
        line
          .querySelector('path[data-fires]')
          ?.getAttribute('stroke-dasharray'),
      ]);
    expect(lines()).toEqual([]);

    await card(SEND).click();
    await expect.poll(lines).toEqual([['fires:send:finished', '3 3']]);
    await card(CREATED).click();
    await expect.poll(lines).toEqual([]);
    await card(FINISHED).click();

    await expect.poll(lines).toEqual([['fires:send:finished', '3 3']]);
  });
});
