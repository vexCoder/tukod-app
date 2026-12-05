import {Send, Split, Zap} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  CanvasActions,
  type PaletteGroup,
  ValidityChip,
  ZoomBar,
} from './CanvasBars';

const GREEN = '#4cb782';
const RED = '#e5534b';

const GROUPS: PaletteGroup[] = [
  {
    kind: 'event',
    name: 'Events',
    note: 'start a run',
    nodes: [{type: 'item_moved', label: 'On item moved', icon: Zap}],
  },
  {
    kind: 'condition',
    name: 'Conditions',
    note: 'true or false',
    nodes: [{type: 'column_is', label: 'Column is', icon: Split}],
  },
  {
    kind: 'action',
    name: 'Actions',
    note: 'passed on',
    nodes: [{type: 'send', label: 'Send', icon: Send}],
  },
];

const bar = () => page.getByRole('toolbar', {name: 'Workflow'});

describe('CanvasActions', () => {
  it('adds a node picked from + Node, by kind', async () => {
    const onAddNode = vi.fn<(type: string) => void>();
    await render(
      <CanvasActions
        groups={GROUPS}
        onAddNode={onAddNode}
        onRename={() => {}}
        onDuplicate={() => {}}
        onRemove={() => {}}
      />,
    );

    await bar().getByRole('button', {name: 'Node'}).click();
    const menu = page.getByRole('menu');
    expect(
      menu
        .getByRole('menuitem')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['On item moved', 'Column is', 'Send']);
    await menu.getByRole('menuitem', {name: 'Column is'}).click();

    expect(onAddNode.mock.calls).toEqual([['column_is']]);
  });

  it('renames, duplicates or removes a saved workflow, in that order', async () => {
    const onRename = vi.fn<() => void>();
    const onDuplicate = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <CanvasActions
        groups={GROUPS}
        onAddNode={() => {}}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onRemove={onRemove}
      />,
    );

    expect(
      bar()
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Node', 'Rename', 'Duplicate', 'Remove']);
    await bar().getByRole('button', {name: 'Rename'}).click();
    await bar().getByRole('button', {name: 'Duplicate'}).click();
    await bar().getByRole('button', {name: 'Remove'}).click();

    expect(onRename).toHaveBeenCalledOnce();
    expect(onDuplicate).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("can't remove the last saved workflow", async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <CanvasActions
        groups={GROUPS}
        onAddNode={() => {}}
        onRename={() => {}}
        onDuplicate={() => {}}
        onRemove={onRemove}
        lastOne
      />,
    );
    const remove = bar().getByRole('button', {name: 'Remove'});

    await expect.element(remove).toBeDisabled();
    await expect
      .element(remove)
      .toHaveAttribute('title', "The last workflow can't be removed");
    await remove.click({force: true});
    expect(onRemove).not.toHaveBeenCalled();
  });
});

describe('ValidityChip', () => {
  it('says Valid in green with no problems, and how many in red otherwise', async () => {
    const onToggle = vi.fn<() => void>();
    const screen = await render(
      <ValidityChip problems={0} onToggle={onToggle} />,
    );
    const valid = page.getByRole('button', {name: 'Valid'});
    expect(styleOf(valid.element().querySelector('svg')!).color).toBe(
      rgb(GREEN),
    );

    await screen.rerender(<ValidityChip problems={2} onToggle={onToggle} />);
    const chip = page.getByRole('button', {name: '2 problems'});
    expect(styleOf(chip.element().querySelector('svg')!).color).toBe(rgb(RED));
    await screen.rerender(
      <ValidityChip problems={1} onToggle={onToggle} open />,
    );
    await page.getByRole('button', {name: '1 problem'}).click();

    expect(onToggle).toHaveBeenCalledOnce();
    await expect
      .element(page.getByRole('button', {name: '1 problem'}))
      .toHaveAttribute('aria-pressed', 'true');
  });
});

describe('ZoomBar', () => {
  it('shows the zoom in whole percent and zooms out, in and to fit', async () => {
    const onZoomOut = vi.fn<() => void>();
    const onZoomIn = vi.fn<() => void>();
    const onFit = vi.fn<() => void>();
    await render(
      <ZoomBar
        zoom={0.834}
        onZoomOut={onZoomOut}
        onZoomIn={onZoomIn}
        onFit={onFit}
      />,
    );
    const zoom = page.getByRole('toolbar', {name: 'Zoom'});

    await expect.element(zoom).toHaveTextContent('83%');
    await zoom.getByRole('button', {name: 'Zoom out'}).click();
    await zoom.getByRole('button', {name: 'Zoom in'}).click();
    await zoom.getByRole('button', {name: 'Fit'}).click();

    expect([onZoomOut, onZoomIn, onFit].map(f => f.mock.calls.length)).toEqual([
      1, 1, 1,
    ]);
  });
});
