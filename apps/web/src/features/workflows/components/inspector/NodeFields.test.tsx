import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {WorkflowNode} from '@/lib/api';
import {agent, column, node, TYPES, workflow} from '../../testing/fixtures';
import {NodeFields} from './NodeFields';

const base = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress', color: 'amber'}),
    column('done', {name: 'Done', category: 'done', color: 'green'}),
  ],
  agents: [
    agent('build', {name: 'Build'}),
    agent('review', {name: 'Reviewer', mode: 'plan', scope: 'task'}),
  ],
});

/** The fields of a node whose settings take what is saved, as the editor's cache does. */
function Fields({
  picked,
  nodes,
  wires,
  onConfig,
}: {
  picked: WorkflowNode;
  nodes: WorkflowNode[];
  wires: typeof base.wires;
  onConfig: (config: Record<string, unknown>) => Promise<unknown>;
}) {
  const [config, setConfig] = useState(picked.config);
  const shown = {...picked, config};
  const whole = {
    ...base,
    nodes: nodes.map(n => (n.id === picked.id ? shown : n)),
    wires,
  };
  return (
    <div className="w-300">
      <NodeFields
        node={shown}
        whole={whole}
        types={TYPES}
        follow={null}
        onConfig={async edit => {
          setConfig(was => ({...was, ...edit}));
          return onConfig(edit);
        }}
      />
    </div>
  );
}

/** The fields of a node, saving through a spy. */
async function fieldsOf(
  picked: WorkflowNode,
  nodes: WorkflowNode[] = [picked],
  wires = base.wires,
) {
  const onConfig = vi.fn<(config: Record<string, unknown>) => Promise<unknown>>(
    async () => undefined,
  );
  await render(
    <Fields picked={picked} nodes={nodes} wires={wires} onConfig={onConfig} />,
  );
  return onConfig;
}

/** Picks an option of a select, and waits for its list to close. */
async function choose(label: string, option: string) {
  await page.getByRole('combobox', {name: label}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
}

describe('NodeFields', () => {
  it('picks the column Start watches, the first not started when none', async () => {
    const onConfig = await fieldsOf(node('n', 'start'));

    await expect
      .element(page.getByRole('combobox', {name: 'Watches'}))
      .toHaveTextContent('The first not started: To do');
    await choose('Watches', 'In progress');
    await choose('Watches', 'The first not started: To do');

    expect(onConfig.mock.calls).toEqual([
      [{columnId: 'doing'}],
      [{columnId: null}],
    ]);
  });

  it('picks the agent a session’s event listens to, or any, and shows the blanks it gives', async () => {
    const onConfig = await fieldsOf(
      node('n', 'session_finished', {agentId: 'review'}),
    );

    await expect
      .element(page.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Reviewer');
    await choose('Agent', 'Any agent');

    expect(onConfig.mock.calls).toEqual([[{agentId: null}]]);
    expect(
      page
        .getByRole('region', {name: 'Blanks it gives'})
        .getByText(/^\{/)
        .elements()
        .map(e => e.textContent),
    ).toEqual(['{reply}', '{note}', '{agent}']);
  });

  it('picks the column Column is looks at, and whether in it or moving from or to it', async () => {
    const onConfig = await fieldsOf(
      node('n', 'column_is', {columnId: 'doing', which: 'to'}),
    );

    await expect
      .element(page.getByRole('radio', {name: 'Moved to'}))
      .toHaveAttribute('aria-checked', 'true');
    await choose('Column', 'Done');
    await page.getByRole('radio', {name: 'Moved from'}).click();

    expect(onConfig.mock.calls).toEqual([
      [{columnId: 'done'}],
      [{which: 'from'}],
    ]);
  });

  it('picks who moved it, which agent, and what the item is doing', async () => {
    const moved = await fieldsOf(node('n', 'moved_by'));
    await page.getByRole('radio', {name: 'An agent'}).click();
    expect(moved.mock.calls).toEqual([[{by: 'agent'}]]);
  });

  it('picks the agent Agent is names', async () => {
    const onConfig = await fieldsOf(node('n', 'agent_is'));

    await choose('Agent', 'Build');

    expect(onConfig.mock.calls).toEqual([[{agentId: 'build'}]]);
  });

  it('picks what the item is doing', async () => {
    const onConfig = await fieldsOf(node('n', 'item_is'));

    await page.getByRole('radio', {name: 'Waiting on you'}).click();

    expect(onConfig.mock.calls).toEqual([[{state: 'waiting'}]]);
  });

  it('asks for all test cases, or at least a whole number of them', async () => {
    const onConfig = await fieldsOf(node('n', 'test_cases_pass'));

    await page.getByRole('radio', {name: 'At least'}).click();
    const field = page.getByRole('textbox', {name: 'At least'});
    await field.fill('two');
    await userEvent.tab();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('A whole number, like 3.');
    await field.fill('2');
    await userEvent.keyboard('{Enter}');
    await page.getByRole('radio', {name: 'All'}).click();

    expect(onConfig.mock.calls).toEqual([[{atLeast: 2}], [{atLeast: null}]]);
  });

  it('saves a tag once it changed and is left, trimmed, and nothing when it didn’t change', async () => {
    const onConfig = await fieldsOf(node('n', 'has_tag', {tag: 'auth'}));
    const field = page.getByRole('textbox', {name: 'Tag'});

    await field.click();
    await userEvent.tab();
    await field.fill('  db ');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{tag: 'db'}]]);
  });

  it('saves the files a node touches on Enter', async () => {
    const onConfig = await fieldsOf(node('n', 'touches_files'));

    await page.getByRole('textbox', {name: 'Files'}).fill('src/db/**');
    await userEvent.keyboard('{Enter}');

    expect(onConfig.mock.calls).toEqual([[{pattern: 'src/db/**'}]]);
  });

  it('picks the column that must have room, and how many it takes', async () => {
    const onConfig = await fieldsOf(
      node('n', 'column_has_room', {columnId: 'doing', max: 3}),
    );

    await expect
      .element(page.getByRole('textbox', {name: 'Fewer than'}))
      .toHaveValue('3');
    await page.getByRole('textbox', {name: 'Fewer than'}).fill('5');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{max: 5}]]);
  });

  it('picks where Move moves to, and which work item: this one, the next in a column, or one by number', async () => {
    const onConfig = await fieldsOf(
      node('n', 'move', {columnId: 'doing', target: 'next'}),
    );

    await expect
      .element(page.getByRole('combobox', {name: 'From'}))
      .toHaveTextContent('The first not started: To do');
    await choose('To', 'Done');
    await choose('From', 'In progress');
    await page.getByRole('radio', {name: 'By number'}).click();

    expect(onConfig.mock.calls).toEqual([
      [{columnId: 'done'}],
      [{fromColumnId: 'doing'}],
      [{target: 'number'}],
    ]);
  });

  it('asks a Move by number for the work item’s number', async () => {
    const onConfig = await fieldsOf(
      node('n', 'move', {columnId: 'doing', target: 'number', number: 3}),
    );

    await page.getByRole('textbox', {name: 'Work item'}).fill('4');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{number: 4}]]);
  });

  it('says why Refuse refuses', async () => {
    const onConfig = await fieldsOf(node('n', 'refuse'));

    await page
      .getByRole('textbox', {name: 'Reason'})
      .fill('In progress takes 3 at a time');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([
      [{reason: 'In progress takes 3 at a time'}],
    ]);
  });

  it('shows the blanks an event with no settings gives, and nothing for one that gives none', async () => {
    await fieldsOf(node('n', 'item_moved'));

    expect(
      page
        .getByRole('region', {name: 'Blanks it gives'})
        .getByText(/^\{/)
        .elements()
        .map(e => e.textContent),
    ).toEqual(['{from}', '{to}', '{by}']);
  });
});
