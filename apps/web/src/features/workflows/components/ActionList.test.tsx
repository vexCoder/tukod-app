import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {WorkflowAction} from '@/lib/api';
import {ActionList, type ActionListProps} from './ActionList';

/** As the design lists the fill-ins under a field where a check can go. */
const FILL_INS =
  'Fill-ins, in a check’s command or what you tell the agent: {project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug} {counter}';

/** The list as a column's "When it leaves", or as `props` change it. */
async function renderList(props: Partial<ActionListProps> = {}) {
  const onSave = vi.fn<(actions: WorkflowAction[]) => Promise<unknown>>(
    async () => {},
  );
  const screen = await render(
    <ActionList
      label="When it leaves"
      place="onLeave"
      actions={[]}
      empty="Nothing yet"
      addLabel="Run a check, approve, or tell the agent"
      onSave={onSave}
      {...props}
    />,
  );
  return {screen, onSave: (props.onSave as typeof onSave) ?? onSave};
}

const field = () => page.getByRole('region', {name: 'When it leaves'});
const adding = () => page.getByRole('form', {name: 'Add to When it leaves'});
const choices = () =>
  adding()
    .getByRole('radio')
    .elements()
    .map(radio => radio.closest('label')?.textContent ?? radio.textContent);

describe('ActionList', () => {
  it('says what shows while there is nothing, with the way to add one', async () => {
    await renderList();

    await expect
      .element(field())
      .toHaveTextContent(
        `When it leavesNothing yetRun a check, approve, or tell the agent${FILL_INS}`,
      );
    expect(page.getByRole('list').elements()).toEqual([]);
  });

  it('lists the actions in the order they run, each in words', async () => {
    await renderList({
      actions: [
        {type: 'run_check', command: 'vp test'},
        {type: 'run_check', command: null},
        {type: 'send_prompt', text: 'Read the diff first.'},
        {type: 'approve'},
        {type: 'test_cases_passed'},
        {type: 'questions_answered'},
      ],
    });

    expect(
      page
        .getByRole('list', {name: 'When it leaves'})
        .getByRole('listitem')
        .elements()
        .map(item => item.textContent),
    ).toEqual([
      'Run vp test',
      'Run a check, with no command yet',
      'Tell the agent: Read the diff first.',
      'Approve',
      'Its test cases passed',
      'Its questions are answered',
    ]);
    await expect.element(page.getByText('Nothing yet')).not.toBeInTheDocument();
  });

  it('takes one out, saving the rest in order', async () => {
    const {onSave} = await renderList({
      actions: [
        {type: 'run_check', command: 'vp test'},
        {type: 'approve'},
        {type: 'send_prompt', text: 'Ship it.'},
      ],
    });

    await page.getByRole('button', {name: 'Remove Approve'}).click();

    expect(onSave.mock.calls).toEqual([
      [
        [
          {type: 'run_check', command: 'vp test'},
          {type: 'send_prompt', text: 'Ship it.'},
        ],
      ],
    ]);
  });

  it('offers, as a work item leaves, checks first, then approve and telling the agent', async () => {
    await renderList();

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();

    expect(choices()).toEqual([
      'Run a check',
      'Its test cases passed',
      'Its questions are answered',
      'Approve',
      'Tell the agent',
    ]);
    await expect
      .element(adding().getByRole('radio', {name: 'Run a check'}))
      .toBeChecked();
  });

  it('offers only checks before a transition', async () => {
    await renderList({place: 'before', label: 'When it leaves'});

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();

    expect(choices()).toEqual([
      'Run a check',
      'Its test cases passed',
      'Its questions are answered',
    ]);
  });

  it('offers no checks as a work item arrives, and lists no fill-ins there', async () => {
    await renderList({place: 'onEnter'});

    expect(field().element().textContent).not.toMatch(/Fill-ins/);
    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();

    expect(choices()).toEqual(['Approve', 'Tell the agent']);
    await expect
      .element(adding().getByRole('radio', {name: 'Approve'}))
      .toBeChecked();
  });

  it('offers no checks after a transition either', async () => {
    await renderList({place: 'after'});

    expect(field().element().textContent).not.toMatch(/Fill-ins/);
    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();

    expect(choices()).toEqual(['Approve', 'Tell the agent']);
  });

  it('adds a check with its command trimmed, after the others, and closes', async () => {
    const {onSave} = await renderList({actions: [{type: 'approve'}]});

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await adding().getByRole('textbox', {name: 'Command'}).fill('  vp test ');
    await adding().getByRole('button', {name: 'Add'}).click();

    await expect.element(adding()).not.toBeInTheDocument();
    expect(onSave.mock.calls).toEqual([
      [[{type: 'approve'}, {type: 'run_check', command: 'vp test'}]],
    ]);
  });

  it('adds a check with no command, which runs nothing', async () => {
    const {onSave} = await renderList();

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await expect
      .element(adding().getByRole('textbox', {name: 'Command'}))
      .toHaveAccessibleDescription('With none, it runs nothing and passes');
    await adding().getByRole('textbox', {name: 'Command'}).fill('   ');
    await adding().getByRole('button', {name: 'Add'}).click();

    expect(onSave.mock.calls).toEqual([[[{type: 'run_check', command: null}]]]);
  });

  it('only adds telling the agent once there is something to tell it', async () => {
    const {onSave} = await renderList();

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await adding().getByRole('radio', {name: 'Tell the agent'}).click();
    const words = adding().getByRole('textbox', {
      name: 'What to tell the agent',
    });
    await expect
      .element(adding().getByRole('button', {name: 'Add'}))
      .toBeDisabled();
    await words.fill('   ');
    await expect
      .element(adding().getByRole('button', {name: 'Add'}))
      .toBeDisabled();
    await words.fill(' Run the linter first ');
    await adding().getByRole('button', {name: 'Add'}).click();

    expect(onSave.mock.calls).toEqual([
      [[{type: 'send_prompt', text: 'Run the linter first'}]],
    ]);
  });

  it('forgets what was typed when another kind is picked', async () => {
    const {onSave} = await renderList();

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await adding().getByRole('radio', {name: 'Tell the agent'}).click();
    await adding()
      .getByRole('textbox', {name: 'What to tell the agent'})
      .fill('Ship it.');
    await adding().getByRole('radio', {name: 'Approve'}).click();
    await adding().getByRole('radio', {name: 'Tell the agent'}).click();

    await expect
      .element(adding().getByRole('textbox', {name: 'What to tell the agent'}))
      .toHaveValue('');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('closes on Cancel or Esc without saving, starting afresh next time', async () => {
    const {onSave} = await renderList();
    const add = page.getByRole('button', {
      name: 'Run a check, approve, or tell the agent',
    });

    await add.click();
    await adding().getByRole('radio', {name: 'Approve'}).click();
    await adding().getByRole('button', {name: 'Cancel'}).click();
    await expect.element(adding()).not.toBeInTheDocument();
    await add.click();
    await expect
      .element(adding().getByRole('radio', {name: 'Run a check'}))
      .toBeChecked();
    await adding().getByRole('textbox', {name: 'Command'}).fill('vp test');
    await userEvent.keyboard('{Escape}');
    await expect.element(adding()).not.toBeInTheDocument();
    await add.click();

    await expect
      .element(adding().getByRole('textbox', {name: 'Command'}))
      .toHaveValue('');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows a refusal and stays open with what was typed, until one is saved', async () => {
    const onSave = vi
      .fn<(actions: WorkflowAction[]) => Promise<unknown>>()
      .mockRejectedValueOnce(
        new Error('The workflow has no column "column-9".'),
      )
      .mockResolvedValue(undefined);
    await renderList({onSave});

    await page
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await adding().getByRole('textbox', {name: 'Command'}).fill('vp test');
    await adding().getByRole('button', {name: 'Add'}).click();
    await expect
      .element(field().getByRole('alert'))
      .toHaveTextContent('The workflow has no column "column-9".');
    await expect
      .element(adding().getByRole('textbox', {name: 'Command'}))
      .toHaveValue('vp test');
    await adding().getByRole('button', {name: 'Add'}).click();

    await expect.element(adding()).not.toBeInTheDocument();
    await expect.element(field().getByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a refusal to take one out', async () => {
    const onSave = vi.fn<(actions: WorkflowAction[]) => Promise<unknown>>(
      async () => {
        throw new Error('The workflow has no column "column-9".');
      },
    );
    await renderList({actions: [{type: 'approve'}], onSave});

    await page.getByRole('button', {name: 'Remove Approve'}).click();

    await expect
      .element(field().getByRole('alert'))
      .toHaveTextContent('The workflow has no column "column-9".');
  });
});
