import {ReactFlow, ReactFlowProvider} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {Transition} from '@/lib/api';
import {FakeBackend} from '@/testing/fake-backend';
import {edgesFrom, nodesFrom, type Picked} from '../utils/canvas';
import {CanvasContext} from './canvas-context';
import {ColumnNode} from './ColumnNode';
import {TransitionEdge} from './TransitionEdge';

const NODE_TYPES = {column: ColumnNode};
const EDGE_TYPES = {transition: TransitionEdge};

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/**
 * The Default workflow on a canvas, its transitions as `change` leaves
 * them, with the one called `picked` picked.
 */
async function renderCanvas({
  picked,
  change = t => t,
}: {
  picked?: string;
  change?: (transition: Transition) => Transition;
} = {}) {
  const backend = new FakeBackend();
  const transitions = backend.transitions.map(change);
  const pickedId = transitions.find(t => t.name === picked)?.id;
  const chosen: Picked = pickedId ? {kind: 'transition', id: pickedId} : null;
  const pick = vi.fn<(picked: Picked) => void>();
  await render(
    <ReactFlowProvider>
      <CanvasContext.Provider value={{pick}}>
        <div style={{width: 1300, height: 500}}>
          <ReactFlow
            nodes={nodesFrom(backend.columns)}
            edges={edgesFrom(transitions, chosen)}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            defaultViewport={{x: 40, y: 220, zoom: 1}}
          />
        </div>
      </CanvasContext.Provider>
    </ReactFlowProvider>,
  );
  return {pick, transitions};
}

const pills = () =>
  page
    .getByRole('button')
    .elements()
    .filter(b => b.hasAttribute('aria-pressed'));

describe('TransitionEdge', () => {
  it('names each transition on its pill, with what it asks', async () => {
    await renderCanvas();

    await expect
      .element(page.getByRole('button', {name: 'Start', exact: true}))
      .toBeVisible();
    expect(
      pills()
        .map(p => p.getAttribute('aria-label'))
        .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
    ).toEqual(['Approve', 'Changes requested, What to fix', 'Finish', 'Start']);
  });

  it('says how many checks stop it and that it approves, after its name', async () => {
    await renderCanvas({
      change: t =>
        t.name === 'Approve'
          ? {
              ...t,
              before: [
                {type: 'run_check', command: 'vp test'},
                {type: 'test_cases_passed'},
              ],
              after: [
                {type: 'send_prompt', text: 'Merge it.'},
                {type: 'approve'},
              ],
            }
          : t.name === 'Finish'
            ? {...t, before: [{type: 'questions_answered'}]}
            : t,
    });

    const approve = page.getByRole('button', {
      name: 'Approve, 2 checks, approves',
      exact: true,
    });
    await expect.element(approve).toHaveTextContent('Approve2 checksapproves');
    await expect
      .element(page.getByRole('button', {name: 'Finish, 1 check', exact: true}))
      .toBeVisible();
  });

  it('shows the picked one pressed, and no other', async () => {
    await renderCanvas({picked: 'Finish'});

    await expect
      .element(page.getByRole('button', {name: 'Finish', exact: true}))
      .toHaveAttribute('aria-pressed', 'true');
    expect(
      pills()
        .filter(p => p.getAttribute('aria-pressed') === 'true')
        .map(p => p.getAttribute('aria-label')),
    ).toEqual(['Finish']);
  });

  it('picks its transition when its pill is clicked', async () => {
    const {pick, transitions} = await renderCanvas();
    const back = transitions.find(t => t.name === 'Changes requested')!;

    await page
      .getByRole('button', {name: 'Changes requested, What to fix'})
      .click();

    expect(pick.mock.calls).toEqual([[{kind: 'transition', id: back.id}]]);
  });
});
