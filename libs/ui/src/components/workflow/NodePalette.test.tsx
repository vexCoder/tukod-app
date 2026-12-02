import {ArrowRightLeft, Send, Split, Zap} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import type {PaletteGroup} from './CanvasBars';
import {NODE_DRAG_TYPE, NodePalette} from './NodePalette';

const TEAL = '#2ba8a8';
const BLUE = '#4c8df6';
const PURPLE = '#a784e0';

const GROUPS: PaletteGroup[] = [
  {
    kind: 'event',
    name: 'Events',
    note: 'start a run, send out the item',
    nodes: [
      {type: 'item_moved', label: 'On item moved', icon: Zap},
      {type: 'session_finished', label: 'On session finished', icon: Zap},
    ],
  },
  {
    kind: 'condition',
    name: 'Conditions',
    note: 'item in, out on true or false',
    nodes: [{type: 'column_is', label: 'Column is', icon: Split}],
  },
  {
    kind: 'action',
    name: 'Actions',
    note: 'item in, passed on',
    nodes: [
      {type: 'send', label: 'Send', icon: Send},
      {type: 'move', label: 'Move', icon: ArrowRightLeft},
    ],
  },
];

const palette = () => page.getByRole('region', {name: 'Nodes'});
const group = (name: string) => palette().getByRole('group', {name});
const row = (name: string) =>
  palette().getByRole('button', {name, exact: true});

describe('NodePalette', () => {
  it('lists each kind’s nodes under its head, each icon in the kind’s colour', async () => {
    await render(<NodePalette groups={GROUPS} />);

    await expect
      .element(palette())
      .toMatchTextContent(/^Nodesdrag onto the canvas/);
    expect(
      ['Events', 'Conditions', 'Actions'].map(name =>
        group(name)
          .getByRole('button')
          .elements()
          .map(e => e.textContent),
      ),
    ).toEqual([
      ['On item moved', 'On session finished'],
      ['Column is'],
      ['Send', 'Move'],
    ]);
    await expect
      .element(group('Events'))
      .toMatchTextContent(/^Eventsstart a run, send out the item/);
    const iconOf = (name: string) =>
      styleOf(row(name).element().querySelector('svg')!).color;
    expect([
      iconOf('On item moved'),
      iconOf('Column is'),
      iconOf('Send'),
    ]).toEqual([rgb(TEAL), rgb(BLUE), rgb(PURPLE)]);
    expect(row('Send').element().getBoundingClientRect().height).toBe(22);
  });

  it('finds nodes by name, and says when none is called that', async () => {
    await render(<NodePalette groups={GROUPS} />);

    await palette().getByRole('textbox', {name: 'Find a node'}).fill('on');
    expect(
      palette()
        .getByRole('button')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['On item moved', 'On session finished']);
    await expect.element(group('Actions')).not.toBeInTheDocument();
    await palette().getByRole('textbox', {name: 'Find a node'}).fill('zzz');

    await expect
      .element(palette())
      .toMatchTextContent('No node is called that.');
  });

  it('adds a node clicked, or picked with Enter', async () => {
    const onAdd = vi.fn<(type: string) => void>();
    await render(<NodePalette groups={GROUPS} onAdd={onAdd} />);

    await row('Move').click();
    row('Column is').element().focus();
    await userEvent.keyboard('{Enter}');

    expect(onAdd.mock.calls).toEqual([['move'], ['column_is']]);
  });

  it('carries the node’s type when it is dragged', async () => {
    await render(
      <div className="flex">
        <NodePalette groups={GROUPS} />
        <div
          data-testid="drop"
          className="size-200"
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.currentTarget.textContent =
              event.dataTransfer.getData(NODE_DRAG_TYPE);
          }}
        />
      </div>,
    );

    await userEvent.dragAndDrop(
      row('On session finished'),
      page.getByTestId('drop'),
    );

    await expect
      .element(page.getByTestId('drop'))
      .toHaveTextContent('session_finished');
  });
});
