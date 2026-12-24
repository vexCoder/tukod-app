import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {WorkflowNode} from '@/lib/api';
import {
  agent,
  column,
  node,
  TYPES,
  wire,
  workflow,
} from '../../testing/fixtures';
import {NodeFields} from './NodeFields';

const base = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress', color: 'amber'}),
    column('done', {name: 'Done', category: 'done', color: 'green'}),
  ],
  agents: [
    agent('build', {name: 'Build'}),
    agent('review', {name: 'Reviewer', mode: 'plan'}),
  ],
});

/** The fields of a node whose settings take what is saved, as the editor's cache does. */
function Fields({
  picked,
  nodes,
  wires,
  onlyIsIn,
  onConfig,
}: {
  picked: WorkflowNode;
  nodes: WorkflowNode[];
  wires: typeof base.wires;
  onlyIsIn: boolean;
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
        onlyIsIn={onlyIsIn}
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
  onlyIsIn = false,
) {
  const onConfig = vi.fn<(config: Record<string, unknown>) => Promise<unknown>>(
    async () => undefined,
  );
  await render(
    <Fields
      picked={picked}
      nodes={nodes}
      wires={wires}
      onlyIsIn={onlyIsIn}
      onConfig={onConfig}
    />,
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
    ).toEqual(['{reply}', '{agent}']);
  });

  it('keeps Which column? off moved to and from when no move starts its chain', async () => {
    const which = node('n', 'column_is', {columnIds: ['done'], which: 'in'});
    await fieldsOf(which, [which], [], true);

    for (const name of ['Moved to', 'Moved from']) {
      const option = page.getByRole('radio', {name});
      await expect.element(option).toBeDisabled();
      await expect
        .element(option)
        .toHaveAttribute('title', 'Needs a task move');
    }
    await expect
      .element(page.getByRole('radio', {name: 'Is in'}))
      .toBeEnabled();
  });

  it('ticks each column Which column? goes out by, kept in the board’s order, and says what each is wired to', async () => {
    const which = node('n', 'column_is', {columnIds: ['done'], which: 'to'});
    const onConfig = await fieldsOf(
      which,
      [which, node('a', 'send'), node('b', 'move')],
      [wire('w1', 'n', 'a', 'done'), wire('w2', 'n', 'b', 'done')],
    );
    const columns = page.getByRole('region', {name: 'Columns'});
    const tick = (name: RegExp) => columns.getByRole('checkbox', {name});

    await expect.element(tick(/^Done/)).toBeChecked();
    await expect.element(tick(/^In progress/)).not.toBeChecked();
    expect(
      columns
        .getByRole('checkbox')
        .elements()
        .map(box => box.closest('label')?.textContent),
    ).toEqual(['To do', 'In progress', 'Donewired to Send, Move']);
    await expect
      .element(
        columns.getByText(
          'Each one ticked is a way out. Anything else goes out by Else. Unticking one removes its wire.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('radio', {name: 'Moved to'}))
      .toHaveAttribute('aria-checked', 'true');
    await tick(/^In progress/).click();
    await expect.element(tick(/^In progress/)).toBeChecked();
    await tick(/^Done/).click();
    await page.getByRole('radio', {name: 'Moved from'}).click();

    expect(onConfig.mock.calls).toEqual([
      [{columnIds: ['doing', 'done']}],
      [{columnIds: ['doing']}],
      [{which: 'from'}],
    ]);
  });

  it('picks who moved it: you, the workflow or an agent', async () => {
    const moved = await fieldsOf(node('n', 'moved_by'));

    await expect
      .element(page.getByRole('radio', {name: 'You'}))
      .toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', {name: 'An agent'}).click();
    await page.getByRole('radio', {name: 'The workflow'}).click();

    expect(moved.mock.calls).toEqual([[{by: 'agent'}], [{by: 'workflow'}]]);
  });

  it('ticks each agent a check takes', async () => {
    const onConfig = await fieldsOf(
      node('n', 'agent_is', {agentIds: ['review']}),
    );
    const tick = (name: string) =>
      page.getByRole('region', {name: 'Agents'}).getByRole('checkbox', {name});

    await expect.element(tick('Reviewer')).toBeChecked();
    await tick('Build').click();
    await expect.element(tick('Build')).toBeChecked();
    await tick('Reviewer').click();

    expect(onConfig.mock.calls).toEqual([
      [{agentIds: ['build', 'review']}],
      [{agentIds: ['build']}],
    ]);
  });

  it('ticks each status Which status? goes out by, all of them on a new one', async () => {
    const onConfig = await fieldsOf(node('n', 'task_is'));
    const statuses = page.getByRole('region', {name: 'Statuses'});

    for (const name of ['Working', 'Waiting', 'Paused', 'Idle']) {
      await expect
        .element(statuses.getByRole('checkbox', {name}))
        .toBeChecked();
    }
    await statuses.getByRole('checkbox', {name: 'Waiting'}).click();

    expect(onConfig.mock.calls).toEqual([
      [{states: ['working', 'paused', 'idle']}],
    ]);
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

  it('saves the labels typed with commas between once they changed and are left, and nothing when they didn’t', async () => {
    const onConfig = await fieldsOf(
      node('n', 'has_label', {labels: ['auth', 'api']}),
    );
    const field = page.getByRole('textbox', {name: 'Labels'});

    await expect.element(field).toHaveValue('auth, api');
    await field.click();
    await userEvent.tab();
    await field.fill('  db ,, auth, ');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{labels: ['db', 'auth']}]]);
  });

  it('saves the files a node touches, one path a line, once they are left', async () => {
    const onConfig = await fieldsOf(
      node('n', 'touches_files', {patterns: ['src/db/**']}),
    );
    const field = page.getByRole('textbox', {name: 'Files'});

    await expect.element(field).toHaveValue('src/db/**');
    await field.click();
    await userEvent.keyboard('{Control>}{End}{/Control}{Enter}*.sql{Enter}');
    expect(onConfig.mock.calls).toEqual([]);
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{patterns: ['src/db/**', '*.sql']}]]);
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

  it('picks where Move moves to, and which task: this one, the next in a column, or one by number', async () => {
    const onConfig = await fieldsOf(
      node('n', 'move', {columnId: 'doing', target: 'next'}),
    );

    await expect
      .element(page.getByRole('combobox', {name: 'From'}))
      .toHaveTextContent('Where new tasks start: To do');
    await choose('To', 'Done');
    await choose('From', 'In progress');
    await page.getByRole('radio', {name: 'By number'}).click();
    await page.getByRole('radio', {name: 'This task'}).click();

    expect(onConfig.mock.calls).toEqual([
      [{columnId: 'done'}],
      [{fromColumnId: 'doing'}],
      [{target: 'number'}],
      [{target: 'this'}],
    ]);
  });

  it('asks a Move by number for the task’s number', async () => {
    const onConfig = await fieldsOf(
      node('n', 'move', {columnId: 'doing', target: 'number', number: 3}),
    );

    await page.getByRole('textbox', {name: 'Task'}).fill('4');
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([[{number: 4}]]);
  });

  it('says why a move is blocked, with the work items left as a blank', async () => {
    const block = node('n', 'refuse');
    const onConfig = await fieldsOf(
      block,
      [node('moving', 'before_task_moved'), block],
      [wire('w', 'moving', 'n')],
    );
    const why = page.getByRole('textbox', {name: 'Why'});

    await expect.element(why).toHaveValue('Finish first: {left}');
    await expect
      .element(page.getByRole('group', {name: 'Blocks'}))
      .not.toBeInTheDocument();
    await why.fill('Still to do: ');
    await page.getByRole('button', {name: 'Put in {left}'}).click();
    await expect.element(why).toHaveValue('Still to do: {left}');
    await userEvent.tab();

    expect(onConfig.mock.calls.at(-1)).toEqual([
      {reason: 'Still to do: {left}'},
    ]);
  });

  it('saves nothing when why a move is blocked is left as it was', async () => {
    const onConfig = await fieldsOf(node('n', 'refuse'));

    await page.getByRole('textbox', {name: 'Why'}).click();
    await userEvent.tab();

    expect(onConfig.mock.calls).toEqual([]);
  });

  it('shows the blanks an event with no settings gives', async () => {
    await fieldsOf(node('n', 'task_moved'));

    expect(
      page
        .getByRole('region', {name: 'Blanks it gives'})
        .getByText(/^\{/)
        .elements()
        .map(e => e.textContent),
    ).toEqual(['{from}', '{to}', '{by}']);
  });

  it.each(['task_created', 'work_items_done'])(
    'has nothing to set for a %s, which gives no blanks',
    async type => {
      await fieldsOf(node('n', type));

      expect(document.querySelector('.w-300')?.childElementCount).toBe(0);
    },
  );
});
