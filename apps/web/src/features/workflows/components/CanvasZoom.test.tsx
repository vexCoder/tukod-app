import {ReactFlow, ReactFlowProvider, type Node} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {CanvasZoom} from './CanvasZoom';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** A card the size the design draws a column's, at `x`. */
const card = (id: string, x: number): Node => ({
  id,
  position: {x, y: 0},
  data: {label: id},
  style: {width: 150, height: 44},
});

/** The bar over an 800 by 600 canvas holding `nodes`, looking from `zoom`. */
async function renderBar(nodes: Node[], zoom = 1) {
  await render(
    <ReactFlowProvider>
      <div style={{width: 800, height: 600}}>
        <ReactFlow
          defaultNodes={nodes}
          defaultViewport={{x: 0, y: 0, zoom}}
          minZoom={0.25}
          maxZoom={2}
        />
      </div>
      <CanvasZoom />
    </ReactFlowProvider>,
  );
}

const bar = () => page.getByRole('toolbar', {name: 'Zoom'});

describe('CanvasZoom', () => {
  it('shows how far in the canvas is, in whole percent', async () => {
    await renderBar([], 0.666);

    await expect.element(bar()).toHaveTextContent('67%');
  });

  it('zooms in, and out again', async () => {
    await renderBar([]);

    await expect.element(bar()).toHaveTextContent('100%');
    await bar().getByRole('button', {name: 'Zoom in'}).click();
    await expect.element(bar()).toHaveTextContent('120%');
    await bar().getByRole('button', {name: 'Zoom out'}).click();
    await bar().getByRole('button', {name: 'Zoom out'}).click();

    await expect.element(bar()).toHaveTextContent('83%');
  });

  it('fits a workflow too wide for the canvas, its first column 40px in', async () => {
    // 1360px of cards in the 680px between the bars' margins: half size.
    await renderBar([card('todo', 0), card('done', 1210)], 1.5);

    await bar().getByRole('button', {name: 'Fit'}).click();

    await expect.element(bar()).toHaveTextContent('50%');
    await expect
      .poll(() => {
        const canvas = document.querySelector('.react-flow')!;
        const todo = document.querySelector('[data-id="todo"]')!;
        return (
          todo.getBoundingClientRect().left -
          canvas.getBoundingClientRect().left
        );
      })
      .toBe(40);
  });

  it('fits a small workflow at life size, no nearer', async () => {
    await renderBar([card('todo', 0)], 0.5);

    await bar().getByRole('button', {name: 'Fit'}).click();

    await expect.element(bar()).toHaveTextContent('100%');
  });
});
