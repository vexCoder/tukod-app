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
  it('makes the column new items land in the only one, starting the one that was', async () => {
    const {backend} = await openTab();

    await row('In progress').click();
    await page.getByRole('checkbox', {name: /New items land here/}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() =>
        rows()
          .elements()
          .map(r => r.textContent?.replace(/\d+ nodes?$/, '')),
      )
      .toEqual([
        'To dostarted',
        'In progressnew items land here',
        'Donedone: items here are finished',
      ]);
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: columnId(backend, 'In progress'),
        name: 'In progress',
        color: 'amber',
        category: 'unstarted',
      },
      {id: columnId(backend, 'To do'), category: 'started'},
    ]);
  });

  it('keeps a column from being both where new items land and done', async () => {
    await openTab();

    await row('To do').click();
    const landing = page.getByRole('checkbox', {name: /New items land here/});
    const done = page.getByRole('checkbox', {name: /Done/});
    await expect.element(landing).toBeChecked();
    await done.click();

    await expect.element(landing).not.toBeChecked();
    await expect.element(done).toBeChecked();
    await landing.click();

    await expect.element(landing).toBeChecked();
    await expect.element(done).not.toBeChecked();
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
    await expect.poll(names).toEqual(['Done', 'To do', 'In progress']);
    expect(saved(backend)).toEqual(['Done', 'To do', 'In progress']);
  });

  it('moves a column one place with the arrow keys on its grip, and not past either end', async () => {
    const {backend} = await openTab();

    await grip('To do').click();
    await userEvent.keyboard('{ArrowUp}');
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(names).toEqual(['In progress', 'To do', 'Done']);
    await expect.element(grip('To do')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(names).toEqual(['In progress', 'Done', 'To do']);
    await userEvent.keyboard('{ArrowDown}');

    expect(inputsOf(backend, 'workflows.columns.moveColumn')).toEqual([
      {id: columnId(backend, 'To do'), to: 2},
      {id: columnId(backend, 'To do'), to: 3},
    ]);
    expect(saved(backend)).toEqual(['In progress', 'Done', 'To do']);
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
    expect(names()).toEqual(['To do', 'In progress', 'Done']);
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

  it('removes a column from its menu', async () => {
    const {backend} = await openTab();

    await row('Done').hover();
    await page.getByRole('button', {name: "Done's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect.element(row('Done')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.columns.removeColumn')).toHaveLength(1);
  });

  it('keeps a column work items are in, saying why', async () => {
    await openTab(async b => {
      const {projectId} = withProject(b);
      const task = await b.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      });
      await b.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Users table',
      });
      return b.workflows.find(w => w.taskId === task.id)!.id;
    });

    await row('To do').hover();
    await page.getByRole('button', {name: "To do's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect
      .element(
        page.getByText(
          'Work items are in that column. Move them out before removing it.',
        ),
      )
      .toBeVisible();
    await expect.element(row('To do')).toBeVisible();
  });
});
