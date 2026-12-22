import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useWorkflow} from '../../api/workflows';
import {ColumnsTab} from './ColumnsTab';

function Tab({id}: {id: string}) {
  const {data} = useWorkflow(id);
  return <ColumnsTab whole={data} />;
}

/** The Columns tab of a workflow: the first saved one, unless `open` says. */
async function openTab(
  open: (backend: FakeBackend) => Promise<string> | string = b =>
    b.workflows[0]!.id,
) {
  return renderComponent(async backend => <Tab id={await open(backend)} />);
}

const rows = () =>
  page.getByRole('list', {name: 'Columns'}).getByRole('listitem');
const row = (name: string) =>
  page
    .getByRole('list', {name: 'Columns'})
    .getByRole('button', {name, exact: true});
const columnId = (backend: FakeBackend, name: string) =>
  backend.columns.find(
    c => c.workflowId === backend.workflows[0]!.id && c.name === name,
  )!.id;
/** What each row says, left to right. */
const texts = () =>
  rows()
    .elements()
    .map(r => r.textContent);
const tick = (name: string) =>
  page.getByRole('checkbox', {name: new RegExp(`^${name}`)});
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
const grip = (name: string) =>
  page.getByRole('button', {name: `Move ${name}`, exact: true});
/** The columns' names, top to bottom. */
const names = () =>
  rows()
    .elements()
    .map(r => r.querySelector('.w-150')?.textContent);
/** The columns' names in the backend, by position. */
const saved = (backend: FakeBackend) =>
  backend.columns
    .filter(c => c.workflowId === backend.workflows[0]!.id)
    .sort((a, b) => a.position - b.position)
    .map(c => c.name);

describe('ColumnsTab', () => {
  it('says what each column is and how many nodes use it', async () => {
    await openTab();

    await expect
      .poll(texts)
      .toEqual([
        'To donew tasks start here0 nodes',
        'In progressstarted2 nodes',
        'Reviewstarted2 nodes',
        'Donedone: moving a task here approves it2 nodes',
      ]);
  });

  it('moves where new tasks start to the column it is ticked on, starting the one that was', async () => {
    const {backend} = await openTab();

    await row('In progress').click();
    await tick('New tasks start here').click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(texts)
      .toEqual([
        'To dostarted0 nodes',
        'In progressnew tasks start here2 nodes',
        'Reviewstarted2 nodes',
        'Donedone: moving a task here approves it2 nodes',
      ]);
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: columnId(backend, 'In progress'),
        name: 'In progress',
        color: 'amber',
        category: 'unstarted',
      },
    ]);
  });

  it('moves Done to the column it is ticked on, starting the one that was', async () => {
    await openTab();

    await row('Review').click();
    await tick('Done').click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(texts)
      .toEqual([
        'To donew tasks start here0 nodes',
        'In progressstarted2 nodes',
        'Reviewdone: moving a task here approves it2 nodes',
        'Donestarted2 nodes',
      ]);
  });

  it.each([
    {name: 'To do', held: 'New tasks start here', other: 'Done'},
    {name: 'Done', held: 'Done', other: 'New tasks start here'},
  ])(
    'can’t untick $held on $name, or tick $other there instead',
    async ({name, held, other}) => {
      await openTab();

      await row(name).click();

      await expect.element(tick(held)).toBeChecked();
      await expect.element(tick(held)).toBeDisabled();
      await expect.element(tick(other)).not.toBeChecked();
      await expect.element(tick(other)).toBeDisabled();
    },
  );

  it('keeps a column from being both where new tasks start and done, and lets a tick be taken back', async () => {
    await openTab();

    await row('Review').click();
    const starts = tick('New tasks start here');
    const done = tick('Done');
    await expect.element(starts).not.toBeChecked();
    await expect.element(done).not.toBeChecked();
    await starts.click();
    await done.click();
    await expect.element(starts).not.toBeChecked();
    await expect.element(done).toBeChecked();
    await done.click();

    await expect.element(starts).not.toBeChecked();
    await expect.element(done).not.toBeChecked();
  });

  it('asks nothing about agents: a column has none', async () => {
    await openTab();

    await row('Review').click();

    await expect.element(tick('Done')).toBeVisible();
    await expect.element(page.getByRole('combobox')).not.toBeInTheDocument();
  });

  it('adds a column at the end, a started gray one', async () => {
    const {backend} = await openTab();

    await page.getByRole('button', {name: 'Add column'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Blocked');
    await page.getByRole('button', {name: 'Add column'}).click();

    await expect
      .element(rows().nth(4))
      .toHaveTextContent('Blockedstarted0 nodes');
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toEqual([
      {
        workflowId: backend.workflows[0]!.id,
        name: 'Blocked',
        color: 'gray',
        category: 'started',
      },
    ]);
  });

  it('drags a column into order by its grip, which shows on hover', async () => {
    const {backend} = await openTab();

    expect(getComputedStyle(grip('Done').element()).opacity).toBe('0');
    await row('Done').hover();
    await expect
      .poll(() => getComputedStyle(grip('Done').element()).opacity)
      .toBe('1');
    await userEvent.dragAndDrop(grip('Done'), row('To do'), {steps: 20});

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.moveColumn'))
      .toEqual([{id: columnId(backend, 'Done'), to: 1}]);
    await expect
      .poll(names)
      .toEqual(['Done', 'To do', 'In progress', 'Review']);
    expect(saved(backend)).toEqual(['Done', 'To do', 'In progress', 'Review']);
  });

  it('moves a column one place with the arrow keys on its grip, and not past either end', async () => {
    const {backend} = await openTab();

    await grip('To do').click();
    await userEvent.keyboard('{ArrowUp}');
    await userEvent.keyboard('{ArrowDown}');
    await expect
      .poll(names)
      .toEqual(['In progress', 'To do', 'Review', 'Done']);
    await expect.element(grip('To do')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect
      .poll(names)
      .toEqual(['In progress', 'Review', 'To do', 'Done']);
    await userEvent.keyboard('{ArrowDown}');
    await expect
      .poll(names)
      .toEqual(['In progress', 'Review', 'Done', 'To do']);
    await userEvent.keyboard('{ArrowDown}');

    expect(inputsOf(backend, 'workflows.columns.moveColumn')).toEqual([
      {id: columnId(backend, 'To do'), to: 2},
      {id: columnId(backend, 'To do'), to: 3},
      {id: columnId(backend, 'To do'), to: 4},
    ]);
    expect(saved(backend)).toEqual(['In progress', 'Review', 'Done', 'To do']);
  });

  it('puts a refused move back, saying why', async () => {
    await renderComponent(backend => {
      backend.api.workflows.columns.moveColumn = async () => {
        throw new Error('The workflow is busy.');
      };
      return <Tab id={backend.workflows[0]!.id} />;
    });

    await grip('Done').click();
    await userEvent.keyboard('{ArrowUp}');

    await expect.element(page.getByText('The workflow is busy.')).toBeVisible();
    expect(names()).toEqual(['To do', 'In progress', 'Review', 'Done']);
  });

  it('changes nothing when the edit is cancelled', async () => {
    const {backend} = await openTab();

    await row('Done').click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Finished');
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(row('Done')).toBeVisible();
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([]);
  });

  it('says why a blank name is refused, and stays open', async () => {
    await openTab();

    await row('Done').click();
    await page.getByRole('textbox', {name: 'Name'}).fill('  ');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('A column needs a name.');
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toBeVisible();
  });

  /** What a column's menu offers, once open. */
  async function menuOf(name: string) {
    await row(name).hover();
    await page.getByRole('button', {name: `${name}'s actions`}).click();
    await expect
      .element(page.getByRole('menuitem', {name: 'Edit column'}))
      .toBeVisible();
    return page
      .getByRole('menuitem')
      .elements()
      .map(item => item.textContent);
  }

  it('removes a column from its menu', async () => {
    const {backend} = await openTab();
    const id = columnId(backend, 'Review');

    expect(await menuOf('Review')).toEqual(['Edit column', 'Remove column']);
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect.element(row('Review')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.columns.removeColumn')).toEqual([{id}]);
  });

  it.each(['To do', 'Done'])(
    'offers no Remove for %s: there is always one of it',
    async name => {
      await openTab();

      expect(await menuOf(name)).toEqual(['Edit column']);
    },
  );

  it('lets the column that was Done be removed once another is', async () => {
    await openTab();

    await row('Review').click();
    await tick('Done').click();
    await page.getByRole('button', {name: 'Save'}).click();
    await expect.element(row('Review')).toBeVisible();

    expect(await menuOf('Done')).toEqual(['Edit column', 'Remove column']);
  });

  it('keeps a column tasks are in, saying why', async () => {
    await openTab(async b => {
      const {projectId} = withProject(b);
      const {id} = await b.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      });
      const {workflowId} = b.projects.find(p => p.id === projectId)!;
      b.changeTask(id, {
        columnId: b.columns.find(
          c => c.workflowId === workflowId && c.name === 'Review',
        )!.id,
      });
      return b.workflows[0]!.id;
    });

    await menuOf('Review');
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect
      .element(
        page.getByText(
          'Tasks are in that column. Move them out before removing it.',
        ),
      )
      .toBeVisible();
    await expect.element(row('Review')).toBeVisible();
  });
});
