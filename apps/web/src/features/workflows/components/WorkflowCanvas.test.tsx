import {ReactFlowProvider} from '@xyflow/react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent, type Locator} from 'vite-plus/test/browser';
import {useState} from 'react';
import {render} from 'vitest-browser-react';
import type {Workflow} from '@/lib/api';
import {FakeBackend} from '@/testing/fake-backend';
import type {Picked, Point} from '../utils/canvas';
import {CanvasContext} from './canvas-context';
import {WorkflowCanvas} from './WorkflowCanvas';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const card = (name: string) => page.getByRole('group', {name, exact: true});
const pill = (name: string) => page.getByRole('button', {name, exact: true});
const picked = () => page.getByRole('status', {name: 'Picked'});

/** The canvas with what it picks kept, as the editor keeps it. */
function Canvas(props: {
  whole: Workflow;
  onMove: (id: string, at: Point) => void;
  onConnect: (from: string, to: string) => void;
  onBusyChange: (busy: boolean) => void;
  width?: number;
}) {
  const {width = 1300, ...rest} = props;
  const [chosen, setChosen] = useState<Picked>(null);
  return (
    <ReactFlowProvider>
      <CanvasContext.Provider value={{pick: setChosen}}>
        <output aria-label="Picked">{JSON.stringify(chosen)}</output>
        <div style={{width, height: 600}}>
          <WorkflowCanvas
            {...rest}
            picked={chosen}
            onPick={setChosen}
            fresh={new Set()}
          />
        </div>
      </CanvasContext.Provider>
    </ReactFlowProvider>
  );
}

/** The Default workflow on the canvas. */
async function renderCanvas(width?: number) {
  const backend = new FakeBackend();
  const whole = await backend.api.workflows.getWorkflow({
    id: backend.workflows[0]!.id,
  });
  const onMove = vi.fn<(id: string, at: Point) => void>();
  const onConnect = vi.fn<(from: string, to: string) => void>();
  const onBusyChange = vi.fn<(busy: boolean) => void>();
  const screen = await render(
    <Canvas
      whole={whole}
      onMove={onMove}
      onConnect={onConnect}
      onBusyChange={onBusyChange}
      width={width}
    />,
  );
  await expect.element(card('Todo')).toBeVisible();
  const column = (name: string) => whole.columns.find(c => c.name === name)!;
  const transition = (name: string) =>
    whole.transitions.find(t => t.name === name)!;
  return {screen, whole, column, transition, onMove, onConnect, onBusyChange};
}

const pickedOf = (kind: 'column' | 'transition', id: string) =>
  JSON.stringify({kind, id});

/** Drags from one place to another, with the pointer moving between. */
async function drag(
  from: Locator,
  to: Locator,
  options: {targetPosition?: {x: number; y: number}} = {},
) {
  await userEvent.dragAndDrop(from, to, {...options, steps: 50});
}

const handleOf = (name: string) =>
  card(name).getByTitle('Drag to another column to add a transition').last();

describe('WorkflowCanvas', () => {
  it('opens fitted to the workflow, its first column 40px in from the left', async () => {
    await renderCanvas();

    await expect
      .poll(
        () =>
          card('Todo').element().getBoundingClientRect().left -
          document.querySelector('.react-flow')!.getBoundingClientRect().left,
      )
      .toBe(40);
  });

  it('opens zoomed out to fit a workflow too wide for it', async () => {
    // 990px of columns in the 580px left between the bars' margins.
    await renderCanvas(700);

    await expect
      .poll(() => card('Todo').element().getBoundingClientRect().width)
      .toBeCloseTo(150 * (580 / 990), 1);
    await expect
      .poll(
        () =>
          card('Todo').element().getBoundingClientRect().left -
          document.querySelector('.react-flow')!.getBoundingClientRect().left,
      )
      .toBeCloseTo(40, 1);
  });

  it('picks a column clicked, and another in its place', async () => {
    const {column} = await renderCanvas();

    await card('Review').click();
    await expect
      .element(picked())
      .toHaveTextContent(pickedOf('column', column('Review').id));
    await card('Done').click();

    await expect
      .element(picked())
      .toHaveTextContent(pickedOf('column', column('Done').id));
    expect(
      [...document.querySelectorAll('[data-picked]')].map(e =>
        e.getAttribute('aria-label'),
      ),
    ).toEqual(['Done']);
  });

  it('picks a column in place of the transition picked', async () => {
    const {column, transition} = await renderCanvas();

    await pill('Finish').click();
    await expect
      .element(picked())
      .toHaveTextContent(pickedOf('transition', transition('Finish').id));
    await expect
      .element(pill('Finish'))
      .toHaveAttribute('aria-pressed', 'true');
    await card('Todo').click();

    await expect
      .element(picked())
      .toHaveTextContent(pickedOf('column', column('Todo').id));
    await expect
      .element(pill('Finish'))
      .toHaveAttribute('aria-pressed', 'false');
  });

  it('picks nothing once the canvas itself is clicked', async () => {
    await renderCanvas();

    await card('Review').click();
    await expect.element(picked()).not.toHaveTextContent('null');
    await page
      .elementLocator(document.querySelector('.react-flow__pane')!)
      .click({position: {x: 600, y: 520}});

    await expect.element(picked()).toHaveTextContent('null');
  });

  it('picks nothing once the canvas is clicked with a transition picked', async () => {
    const {transition} = await renderCanvas();

    await pill('Approve').click();
    await expect
      .element(picked())
      .toHaveTextContent(pickedOf('transition', transition('Approve').id));
    await page
      .elementLocator(document.querySelector('.react-flow__pane')!)
      .click({position: {x: 600, y: 520}});

    await expect.element(picked()).toHaveTextContent('null');
  });

  it('is busy while the canvas itself is dragged, but not as it is wheeled', async () => {
    const {onBusyChange} = await renderCanvas();
    const pane = page.elementLocator(
      document.querySelector('.react-flow__pane')!,
    );
    onBusyChange.mockClear();

    await pane.hover({position: {x: 600, y: 520}});
    await userEvent.wheel(pane, {delta: {y: 100}});
    await expect.poll(() => onBusyChange.mock.calls.length).toBeGreaterThan(0);
    expect(onBusyChange.mock.calls.flat()).not.toContain(true);
    onBusyChange.mockClear();
    await drag(pane, pane, {targetPosition: {x: 700, y: 540}});

    await expect.poll(() => onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it('moves the picked column with the arrow keys, saying where to', async () => {
    const {column, onMove} = await renderCanvas();

    await card('Done').click();
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');

    await expect
      .poll(() => onMove.mock.calls)
      .toEqual([[column('Done').id, {x: 860, y: 0}]]);
  });

  it('moves a column where it is let go, on the 20px grid, busy while it is dragged', async () => {
    const {column, onMove, onBusyChange} = await renderCanvas();
    const at = card('Done').element().getBoundingClientRect();
    const area = document.querySelector('.react-flow')!.getBoundingClientRect();
    onBusyChange.mockClear();

    await drag(
      card('Done'),
      page.elementLocator(document.querySelector('.react-flow__pane')!),
      {
        targetPosition: {
          x: at.left - area.left + at.width / 2 + 47,
          y: at.top - area.top + at.height / 2 + 72,
        },
      },
    );

    await expect
      .poll(() => onMove.mock.calls)
      .toEqual([[column('Done').id, {x: 880, y: 80}]]);
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
    // It doesn't pick what it moves.
    await expect.element(picked()).toHaveTextContent('null');
  });

  it('says a transition was drawn from one column to another', async () => {
    const {column, onConnect, onBusyChange} = await renderCanvas();
    onBusyChange.mockClear();

    await drag(handleOf('In progress'), card('Done'));

    await expect
      .poll(() => onConnect.mock.calls)
      .toEqual([[column('In progress').id, column('Done').id]]);
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it('takes no second transition the same way, nor one back into its own column', async () => {
    const {onConnect} = await renderCanvas();

    await drag(handleOf('Todo'), card('In progress'));
    await drag(handleOf('Review'), card('Review'));

    expect(onConnect).not.toHaveBeenCalled();
  });

  it('takes a transition back the other way', async () => {
    const {column, onConnect} = await renderCanvas();

    await drag(handleOf('In progress'), card('Todo'));

    await expect
      .poll(() => onConnect.mock.calls)
      .toEqual([[column('In progress').id, column('Todo').id]]);
  });

  it('shows the columns as they change, each where it was', async () => {
    const {screen, whole, onMove, onConnect, onBusyChange} =
      await renderCanvas();
    const before = card('Review').element().getBoundingClientRect();

    await screen.rerender(
      <Canvas
        whole={{
          ...whole,
          columns: whole.columns.map(c =>
            c.name === 'Review' ? {...c, name: 'Checks'} : c,
          ),
        }}
        onMove={onMove}
        onConnect={onConnect}
        onBusyChange={onBusyChange}
      />,
    );

    await expect.element(card('Checks')).toBeVisible();
    await expect.element(card('Review')).not.toBeInTheDocument();
    const after = card('Checks').element().getBoundingClientRect();
    expect([after.left, after.top]).toEqual([before.left, before.top]);
  });
});
