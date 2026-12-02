import {NODE_DRAG_TYPE} from '@tukod/ui';
import {ReactFlowProvider} from '@xyflow/react';
import {useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent, type Locator} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {Workflow} from '@/lib/api';
import {
  agent,
  column,
  node,
  TYPES,
  wire,
  workflow,
} from '../../testing/fixtures';
import type {Point} from '../../utils/geometry';
import type {Follow} from '../../utils/graph';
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
    node('start', 'start', {}, {x: 0, y: 0}),
    node('moved', 'item_moved', {}, {x: 0, y: 144}),
    node(
      'into',
      'column_is',
      {columnId: 'done', which: 'to'},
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
  wires: [wire('w1', 'moved', 'into'), wire('w2', 'into', 'send', 'true')],
});

const START = 'Start: each item in To do';
const INTO = 'Column is: moved to Done';
const SEND = 'Send: “Hand it over” → Build';
const FINISHED = 'On session finished: any agent';
const card = (label: string) =>
  page.getByRole('group', {name: label, exact: true});
const pane = () =>
  page.elementLocator(document.querySelector('.react-flow__pane')!);
const picked = () => page.getByRole('status', {name: 'Picked'});

/** The canvas with what it picks kept, as the editor keeps it. */
function Canvas(props: {
  whole: Workflow;
  follow?: Follow | null;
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
        onDragStart={e => e.dataTransfer.setData(NODE_DRAG_TYPE, 'has_tag')}
        className="h-20 w-80"
      >
        Has tag
      </div>
      <div style={{width: 1200, height: 700}}>
        <WorkflowCanvas
          whole={props.whole}
          types={TYPES}
          problems={[]}
          follow={props.follow ?? null}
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

async function renderCanvas(given: Workflow = whole) {
  const on = {
    move: vi.fn<(id: string, at: Point) => void>(),
    connect: vi.fn<(c: Connection) => void>(),
    drop: vi.fn<(type: string, at: Point) => void>(),
    remove: vi.fn<(p: NonNullable<Picked>) => void>(),
  };
  const screen = await render(<Canvas whole={given} on={on} />);
  await expect.element(card(START)).toBeVisible();
  return {on, screen};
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
          card(START).element().getBoundingClientRect().left -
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

  it('wires a condition’s true and false ways out onto another node', async () => {
    const {on} = await renderCanvas();

    await drag(card(INTO).getByTitle(WAY_OUT_TITLE).last(), card(SEND));
    await drag(
      card('On item moved: A work item moved to another column.').getByTitle(
        WAY_OUT_TITLE,
      ),
      card(SEND),
    );

    await expect
      .poll(() => on.connect.mock.calls)
      .toEqual([
        [{from: 'into', port: 'false', to: 'send'}],
        [{from: 'moved', port: 'out', to: 'send'}],
      ]);
  });

  it('lets a wire be dropped on an event, for the API to say why not', async () => {
    const {on} = await renderCanvas();

    await drag(card(INTO).getByTitle(WAY_OUT_TITLE).first(), card(FINISHED));

    await expect
      .poll(() => on.connect.mock.calls)
      .toEqual([[{from: 'into', port: 'true', to: 'finished'}]]);
  });

  it('adds a node dragged in from the palette where it is let go, on the grid', async () => {
    const {on} = await renderCanvas();

    await drag(page.getByTestId('palette'), pane(), {
      targetPosition: {x: 700, y: 520},
    });

    await expect.poll(() => on.drop.mock.calls.length).toBe(1);
    const [type, at] = on.drop.mock.calls[0]!;
    expect(type).toBe('has_tag');
    expect([at.x % 12, at.y % 12]).toEqual([0, 0]);
  });

  it('removes the picked node or wire with Delete, but never Start', async () => {
    const {on} = await renderCanvas();

    await card(INTO).click();
    await userEvent.keyboard('{Delete}');
    await card(START).click();
    await userEvent.keyboard('{Delete}');
    await page
      .elementLocator(
        document.querySelector('[data-id="w1"] .react-flow__edge-interaction')!,
      )
      .click({force: true});
    await userEvent.keyboard('{Backspace}');

    await expect
      .poll(() => on.remove.mock.calls)
      .toEqual([[{kind: 'node', id: 'into'}], [{kind: 'wire', id: 'w1'}]]);
  });

  it('draws a dashed line from each Send to the events its agent fires', async () => {
    await renderCanvas();

    const line = document.querySelector(
      '[data-id="fires:send:finished"] path[data-fires]',
    );
    expect(line?.getAttribute('stroke-dasharray')).toBe('3 3');
    expect(line?.getAttribute('data-fires')).toBe('quiet');
  });

  it('lights a followed item’s wires, and labels a loop at its limit', async () => {
    const on = {
      move: vi.fn<(id: string, at: Point) => void>(),
      connect: vi.fn<(c: Connection) => void>(),
      drop: vi.fn<(type: string, at: Point) => void>(),
      remove: vi.fn<(p: NonNullable<Picked>) => void>(),
    };
    await render(
      <Canvas
        whole={whole}
        on={on}
        follow={{
          number: 2,
          nodes: new Set(['moved', 'into', 'send']),
          wires: new Set(['w1']),
          here: 'send',
          hereText: 'W2 is here',
          stopped: 'send',
          rounds: 5,
        }}
      />,
    );
    await expect.element(card(START)).toBeVisible();

    await expect
      .poll(() =>
        document
          .querySelector('[data-id="w1"] path[data-lit]')
          ?.getAttribute('stroke-width'),
      )
      .toBe('2');
    expect(document.querySelector('[data-id="w2"] path[data-lit]')).toBeNull();
    await expect
      .element(page.getByText('fires again · stops and asks after 5 rounds'))
      .toBeVisible();
  });
});
