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
const checkbox = (name: string) =>
  page.getByRole('checkbox', {name: new RegExp(`^${name}`)});
const commentsTo = () => page.getByRole('combobox', {name: 'Comments go to'});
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
  it('says what each column is, who gets its comments and how many nodes use it', async () => {
    await openTab(async b => {
      b.columns.find(c => c.name === 'Review')!.agentId = null;
      return b.workflows[0]!.id;
    });

    await expect
      .poll(texts)
      .toEqual([
        'To donew tasks land hereBuild0 nodes',
        'In progressstartedBuild1 node',
        'Reviewstartedno agent1 node',
        'Donedone: moving a task here approves itBuild1 node',
      ]);
  });

  it('makes the column new tasks land in the only one, starting the one that was', async () => {
    const {backend} = await openTab();

    await row('In progress').click();
    await checkbox('New tasks land here').click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(texts)
      .toEqual([
        'To dostartedBuild0 nodes',
        'In progressnew tasks land hereBuild1 node',
        'ReviewstartedBuild1 node',
        'Donedone: moving a task here approves itBuild1 node',
      ]);
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {
        id: columnId(backend, 'In progress'),
        name: 'In progress',
        color: 'amber',
        agentId: backend.agents[0]!.id,
        category: 'unstarted',
      },
      {id: columnId(backend, 'To do'), category: 'started'},
    ]);
  });

  it('keeps a column from being both where new tasks land and done', async () => {
    await openTab();

    await row('To do').click();
    const landing = checkbox('New tasks land here');
    const done = checkbox('Done');
    await expect.element(landing).toBeChecked();
    await expect
      .element(page.getByText('Moving a task here approves it.'))
      .toBeVisible();
    await done.click();

    await expect.element(landing).not.toBeChecked();
    await expect.element(done).toBeChecked();
    await landing.click();

    await expect.element(landing).toBeChecked();
    await expect.element(done).not.toBeChecked();
  });

  it('picks which agent a column’s comments go to, or none', async () => {
    const {backend} = await openTab(async b => {
      const id = b.workflows[0]!.id;
      await b.api.workflows.agents.addAgent({workflowId: id, name: 'Reviewer'});
      return id;
    });

    await row('Review').click();
    await expect.element(commentsTo()).toHaveTextContent('Build');
    await expect
      .element(commentsTo())
      .toHaveAccessibleDescription(
        'Who reads what you say on a task in this column. Name another with an @.',
      );
    await commentsTo().click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(o => o.textContent),
    ).toEqual(['No agent', 'Build', 'Reviewer']);
    await page.getByRole('option', {name: 'Reviewer'}).click();
    await page.getByRole('button', {name: 'Save'}).click();
    await expect
      .element(rows().nth(2))
      .toHaveTextContent('ReviewstartedReviewer1 node');
    await row('Review').click();
    await commentsTo().click();
    await page.getByRole('option', {name: 'No agent'}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(rows().nth(2))
      .toHaveTextContent('Reviewstartedno agent1 node');
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual(
      [backend.agents.find(a => a.name === 'Reviewer')!.id, null].map(
        agentId => ({
          id: columnId(backend, 'Review'),
          name: 'Review',
          color: 'blue',
          agentId,
          category: 'started',
        }),
      ),
    );
  });

  it('adds a column at the end, its comments going to the first agent', async () => {
    const {backend} = await openTab();

    await page.getByRole('button', {name: 'Add column'}).click();
    await expect.element(commentsTo()).toHaveTextContent('Build');
    await page.getByRole('textbox', {name: 'Name'}).fill('Blocked');
    await page.getByRole('button', {name: 'Add column'}).click();

    await expect
      .element(rows().nth(4))
      .toHaveTextContent('BlockedstartedBuild0 nodes');
    expect(inputsOf(backend, 'workflows.columns.addColumn')).toEqual([
      {
        workflowId: backend.workflows[0]!.id,
        name: 'Blocked',
        color: 'gray',
        agentId: backend.agents[0]!.id,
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

  it('removes a column from its menu', async () => {
    const {backend} = await openTab();

    await row('Done').hover();
    await page.getByRole('button', {name: "Done's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect.element(row('Done')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.columns.removeColumn')).toHaveLength(1);
  });

  it('keeps a column tasks are in, saying why', async () => {
    await openTab(async b => {
      const {projectId} = withProject(b);
      await b.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      });
      return b.workflows[0]!.id;
    });

    await row('To do').hover();
    await page.getByRole('button', {name: "To do's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove column'}).click();

    await expect
      .element(
        page.getByText(
          'Tasks are in that column. Move them out before removing it.',
        ),
      )
      .toBeVisible();
    await expect.element(row('To do')).toBeVisible();
  });
});
