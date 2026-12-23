import {LoaderCircle, Play, Send, Split, TriangleAlert} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {GraphNode, NodeCode, type NodeWay} from './GraphNode';

// The design's colours (handover §0 and §6).
const TEAL = '#2ba8a8';
const BLUE = '#4c8df6';
const PURPLE = '#a784e0';
const EDGE = '#1e1f23';
const ACCENT = '#e6e6e8';
const FAINT = '#5a5b61';
const MUTED = '#8a8b91';
const AMBER = '#e4b64b';
const ORANGE = '#e5734f';
const RED = '#e5534b';
const PORT = '#4a4b52';

const OUT: NodeWay[] = [{id: 'out'}];
const YES_NO: NodeWay[] = [
  {id: 'yes', label: 'yes'},
  {id: 'no', label: 'no', rest: true},
];

const node = (label: string) => page.getByRole('group', {name: label});
const box = (label: string) => node(label).element().getBoundingClientRect();
const stripeOf = (label: string) =>
  node(label).element().querySelector('[aria-hidden].h-2')!;
const portOf = (label: string, slot: string) =>
  node(label).element().querySelector(`[data-port="${slot}"]`)!;

describe('GraphNode', () => {
  it('is 180 wide with a 2px stripe in its kind’s colour, or 165 on a busy canvas', async () => {
    await render(
      <div className="flex flex-col gap-40 p-40">
        <GraphNode
          kind="event"
          icon={Play}
          name="Start"
          label="Start"
          ways={OUT}
        />
        <GraphNode
          kind="condition"
          icon={Split}
          name="Column is"
          label="Column is"
          ways={YES_NO}
          input
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="Send"
          ways={OUT}
          input
          narrow
        />
      </div>,
    );

    expect(box('Start').width).toBe(180);
    expect(box('Send').width).toBe(165);
    expect(stripeOf('Start').getBoundingClientRect().height).toBe(2);
    expect(styleOf(stripeOf('Start')).backgroundColor).toBe(rgb(TEAL));
    expect(styleOf(stripeOf('Column is')).backgroundColor).toBe(rgb(BLUE));
    expect(styleOf(stripeOf('Send')).backgroundColor).toBe(rgb(PURPLE));
    expect(styleOf(node('Start').element()).borderTopColor).toBe(rgb(EDGE));
  });

  it('shows its line of what it does, a column’s name in mono, and a lock when it always stays', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="event"
          icon={Play}
          name="Start"
          label="Start"
          ways={OUT}
          locked
        >
          each item in <NodeCode>To do</NodeCode>
        </GraphNode>
      </div>,
    );

    await expect
      .element(node('Start'))
      .toHaveTextContent('Starteach item in To do');
    await expect
      .element(node('Start').getByRole('img', {name: 'Always on the canvas'}))
      .toBeVisible();
    const code = node('Start').getByText('To do').element();
    expect(styleOf(code).fontFamily).toContain('Iosevka');
    expect(styleOf(code).fontSize).toBe('11px');
  });

  it('cuts a long line short after two lines, so the node keeps its size', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="Send"
          ways={OUT}
          input
        >
          {
            'to Build: Do this item, make the change in your folder, send it to the combined folder and run the tests there until they pass.'
          }
        </GraphNode>
      </div>,
    );

    const line = node('Send')
      .element()
      .querySelector('p')!
      .getBoundingClientRect();
    // Two lines of Inter 12 at 140%, then the body's 8 to the node's edge.
    expect(line.height).toBeCloseTo(12 * 1.4 * 2, 0);
    expect(box('Send').bottom - line.bottom).toBeCloseTo(8 + 1, 0);
  });

  it('has its way in on the left, 4 out and 12 down, and its one way out on the right', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="Send"
          ways={OUT}
          input
        />
      </div>,
    );

    const at = box('Send');
    const into = portOf('Send', 'in').getBoundingClientRect();
    const out = portOf('Send', 'out').getBoundingClientRect();
    expect([into.width, into.height]).toEqual([8, 8]);
    expect([into.left - at.left, into.top - at.top]).toEqual([-4, 12]);
    expect([out.right - at.right, out.top - at.top]).toEqual([4, 12]);
    expect(styleOf(portOf('Send', 'in')).borderTopColor).toBe(rgb(PORT));
  });

  it('has no way in when it is an event, and none out when it has no ways', async () => {
    await render(
      <div className="p-40">
        <GraphNode kind="event" icon={Play} name="End" label="End" ways={[]} />
      </div>,
    );

    expect(portOf('End', 'in')).toBeNull();
    expect(portOf('End', 'out')).toBeNull();
  });

  it('gives a check a row each for yes and no, each with its way out level with its middle', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="condition"
          icon={Split}
          name="Column is"
          label="Column is"
          ways={YES_NO}
          input
        >
          moved to <NodeCode>Done</NodeCode>
        </GraphNode>
      </div>,
    );

    const rows = [
      ...node('Column is').element().querySelectorAll('[data-way]'),
    ];
    expect(rows.map(r => r.textContent)).toEqual(['yes', 'no']);
    for (const row of rows) {
      const middle = row.getBoundingClientRect();
      const port = row.querySelector('[data-port]')!.getBoundingClientRect();
      expect(middle.height).toBe(18);
      expect(port.top + 4).toBe(middle.top + 9);
      expect(port.right - box('Column is').right).toBe(4);
    }
  });

  it('gives a switch a row for each choice in order, a column’s colour before its name, and the one for the rest fainter, saying what it takes', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="condition"
          icon={Split}
          name="Which column?"
          label="Which column?"
          ways={[
            {id: 'c2', label: 'In progress', color: 'amber'},
            {id: 'c3', label: 'A column whose name is far too long for a node'},
            {
              id: 'other',
              label: 'Else',
              rest: true,
              hint: 'Any other column: To do',
            },
          ]}
          input
        />
      </div>,
    );

    const rows = [
      ...node('Which column?').element().querySelectorAll('[data-way]'),
    ];
    expect(rows.map(r => [r.getAttribute('data-way'), r.textContent])).toEqual([
      ['c2', 'In progress'],
      ['c3', 'A column whose name is far too long for a node'],
      ['other', 'Else'],
    ]);
    expect(rows.map(r => styleOf(r).color)).toEqual(
      [MUTED, MUTED, FAINT].map(rgb),
    );
    const marks = rows.map(r => r.querySelector('[data-color]'));
    expect(marks.map(m => m && styleOf(m).backgroundColor)).toEqual([
      rgb(AMBER),
      null,
      null,
    ]);
    expect(marks[0]!.getBoundingClientRect().right).toBeLessThan(
      node('Which column?')
        .getByText('In progress')
        .element()
        .getBoundingClientRect().left,
    );
    await expect
      .element(node('Which column?').getByTitle('Any other column: To do'))
      .toHaveTextContent('Else');
    // A long name is cut short, not wrapped or run over the edge.
    expect(box('Which column?').width).toBe(180);
    expect(rows[1]!.getBoundingClientRect().height).toBe(18);
    expect(
      rows[1]!.querySelector('span')!.getBoundingClientRect().left,
    ).toBeGreaterThan(box('Which column?').left);
  });

  it('puts what the canvas gives in each port', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="condition"
          icon={Split}
          name="Column is"
          label="Column is"
          ways={YES_NO}
          input
          port={slot => <i>{slot} here</i>}
        />
      </div>,
    );

    expect(portOf('Column is', 'in').textContent).toBe('in here');
    expect(portOf('Column is', 'yes').textContent).toBe('yes here');
    expect(portOf('Column is', 'no').textContent).toBe('no here');
  });

  it('takes its edge from what it shows: picked, on a path, here, stopped or at fault', async () => {
    await render(
      <div className="flex flex-col gap-40 p-40">
        <GraphNode
          kind="action"
          icon={Send}
          name="A"
          label="picked"
          ways={OUT}
          selected
          mark="problem"
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="B"
          label="path"
          ways={OUT}
          mark="path"
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="C"
          label="here"
          ways={OUT}
          mark="here"
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="D"
          label="stopped"
          ways={OUT}
          mark="stopped"
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="E"
          label="problem"
          ways={OUT}
          mark="problem"
        />
      </div>,
    );

    const edge = (label: string) =>
      styleOf(node(label).element()).borderTopColor;
    expect(edge('picked')).toBe(rgb(ACCENT));
    expect(edge('path')).toBe(rgb(FAINT));
    expect(edge('here')).toBe(rgb(AMBER));
    expect(edge('stopped')).toBe(rgb(ORANGE));
    expect(edge('problem')).toBe(rgb(RED));
  });

  it('is at 40% off a followed item’s path', async () => {
    await render(
      <div className="p-40">
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="Send"
          ways={OUT}
          faded
        />
      </div>,
    );

    await expect
      .poll(() => styleOf(node('Send').element()).opacity)
      .toBe('0.4');
  });

  it('shows a tag 28 above it, edged and marked in its state’s colour', async () => {
    await render(
      <div className="flex flex-col gap-60 p-60">
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="here"
          ways={OUT}
          mark="here"
          tag={{
            icon: LoaderCircle,
            text: 'W2 is here · Build is working',
            tone: 'working',
            spin: true,
          }}
        />
        <GraphNode
          kind="action"
          icon={Send}
          name="Send"
          label="stopped"
          ways={OUT}
          mark="stopped"
          tag={{
            icon: TriangleAlert,
            text: 'Stopped after 5 rounds',
            tone: 'needs-you',
          }}
        />
      </div>,
    );

    const tag = node('here').getByRole('status');
    await expect
      .element(tag)
      .toHaveTextContent('W2 is here · Build is working');
    expect(tag.element().getBoundingClientRect().top - box('here').top).toBe(
      -28,
    );
    expect(styleOf(tag.element()).borderTopColor).toBe(rgb(AMBER));
    expect(styleOf(tag.element().querySelector('svg')!).color).toBe(rgb(AMBER));
    const stopped = node('stopped').getByRole('status');
    await expect.element(stopped).toHaveTextContent('Stopped after 5 rounds');
    expect(styleOf(stopped.element()).borderTopColor).toBe(rgb(ORANGE));
  });
});
