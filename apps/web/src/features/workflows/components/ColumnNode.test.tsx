import {ReactFlow, ReactFlowProvider} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {FakeBackend} from '@/testing/fake-backend';
import {nodesFrom} from '../utils/canvas';
import {ColumnNode, HANDLE_TITLE} from './ColumnNode';

const NODE_TYPES = {column: ColumnNode};

/** The Default workflow's columns as cards, with the one called `picked` picked. */
async function renderCards(picked?: string) {
  const backend = new FakeBackend();
  const nodes = nodesFrom(backend.columns).map(node => ({
    ...node,
    selected: node.data.column.name === picked,
  }));
  await render(
    <ReactFlowProvider>
      <div style={{width: 1200, height: 400}}>
        <ReactFlow nodes={nodes} edges={[]} nodeTypes={NODE_TYPES} />
      </div>
    </ReactFlowProvider>,
  );
  for (const column of backend.columns) {
    await expect.element(card(column.name)).toBeVisible();
  }
}

const card = (name: string) => page.getByRole('group', {name, exact: true});

describe('ColumnNode', () => {
  it('shows each column by name, with who works it', async () => {
    await renderCards();

    await expect
      .element(card('Todo').getByRole('img', {name: 'You work it'}))
      .toBeVisible();
    await expect
      .element(
        card('In progress').getByRole('img', {name: 'An agent works it'}),
      )
      .toBeVisible();
    await expect
      .element(card('Review').getByRole('img', {name: 'An agent works it'}))
      .toBeVisible();
    await expect
      .element(card('Done').getByRole('img', {name: 'You work it'}))
      .toBeVisible();
  });

  it('has a handle each side to draw a transition from', async () => {
    await renderCards();

    const handles = card('Review').getByTitle(HANDLE_TITLE);
    expect(handles.elements()).toHaveLength(2);
    expect(HANDLE_TITLE).toBe('Drag to another column to add a transition');
    expect(
      handles.elements().map(handle => handle.dataset['handlepos']),
    ).toEqual(['left', 'right']);
    expect(
      handles
        .elements()
        .map(handle => handle.classList.contains('connectablestart')),
    ).toEqual([true, true]);
  });

  it('takes a transition dropped anywhere on it, but none drawn from it', async () => {
    await renderCards();

    const drop = card('Review')
      .element()
      .querySelector('.react-flow__handle.target')!;
    expect(drop.classList.contains('connectablestart')).toBe(false);
    expect(drop.classList.contains('connectableend')).toBe(true);
    const box = drop.getBoundingClientRect();
    // All of the card inside its edge.
    const inside = drop.parentElement!;
    expect([box.width, box.height]).toEqual([
      inside.clientWidth,
      inside.clientHeight,
    ]);
    expect([box.width, box.height]).toEqual([148, 42]);
  });

  it('marks the picked column only', async () => {
    await renderCards('Review');

    expect(
      [...document.querySelectorAll('[data-picked]')].map(e =>
        e.getAttribute('aria-label'),
      ),
    ).toEqual(['Review']);
  });
});
