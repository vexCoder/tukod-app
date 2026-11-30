import {useParams} from '@tanstack/react-router';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {WorkflowEditor} from './WorkflowEditor';

// The design's window: the canvas shows the Default workflow at life size.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const canvas = () => page.getByRole('region', {name: 'Canvas'});
const toolbar = () => canvas().getByRole('toolbar', {name: 'Workflow'});
const card = (name: string) => canvas().getByRole('group', {name, exact: true});
const inspector = (title: string) =>
  page.getByRole('complementary', {name: title, exact: true});
const bar = () => page.getByRole('banner', {name: 'Window bar'});
const HINT = 'Drag from a handle to another column to add a transition';

/** The editor on the workflow the URL names, as its route hands it in. */
function Routed() {
  const {workflowId} = useParams({strict: false});
  return <WorkflowEditor workflowId={workflowId!} />;
}

/** The editor on the workflow `open` names, once `seed` has filled the backend. */
async function openEditor(
  seed?: (backend: FakeBackend) => Promise<unknown>,
  open: (backend: FakeBackend) => string = b => b.workflows[0]!.id,
) {
  const mounted = await renderComponent(async backend => {
    await seed?.(backend);
    return {
      // The room the app's frame leaves a screen under its window bar.
      ui: (
        <div style={{height: 864}}>
          <Routed />
        </div>
      ),
      route: '/workflows/$workflowId',
      path: `/workflows/${open(backend)}`,
    };
  });
  await expect.element(card('Todo')).toBeVisible();
  return mounted;
}

/** linkhq's task `Google auth`, with a work item on its board's Todo. */
async function withTask(backend: FakeBackend) {
  const {projectId} = withProject(backend);
  const task = await backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  await backend.api.tasks.workItems.addWorkItem({
    taskId: task.id,
    title: 'Sign in with Google',
  });
  return task;
}

const boardOf = (backend: FakeBackend) =>
  backend.workflows.find(w => w.taskId !== null)!.id;

describe('WorkflowEditor', () => {
  it('names a saved workflow in the window bar, with its own actions', async () => {
    await openEditor();

    await expect.element(bar()).toHaveTextContent('Defaultsaved workflow');
    await expect
      .element(toolbar().getByRole('button', {name: 'Rename'}))
      .toBeEnabled();
    await expect
      .element(toolbar().getByRole('button', {name: 'Remove'}))
      .toBeEnabled();
    await expect
      .element(toolbar().getByRole('button', {name: 'Save as workflow'}))
      .not.toBeInTheDocument();
  });

  it('names a board by its task, and saves it as a workflow in place of renaming or removing it', async () => {
    await openEditor(withTask, boardOf);

    await expect
      .element(bar())
      .toHaveTextContent(
        'LIN-1 Google auththis task’s board, copied from Default',
      );
    expect(
      toolbar()
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Column', 'Save as workflow']);
    expect(bar().getByRole('button').elements()).toEqual([]);
  });

  it('opens with nothing picked and the hint how to add a transition', async () => {
    await openEditor();

    await expect.element(canvas().getByText(HINT)).toBeVisible();
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
  });

  it('shows why a change on the canvas is refused in place of the hint, until one is made', async () => {
    const {backend} = await openEditor();
    const columns = backend.api.workflows.columns;
    const add = columns.addColumn;
    // Refused once, as if the workflow were gone meanwhile.
    columns.addColumn = async ({workflowId}) => {
      columns.addColumn = add;
      throw new Error(`There is no workflow "${workflowId}".`);
    };

    await toolbar().getByRole('button', {name: 'Column'}).click();
    await expect
      .element(canvas().getByRole('alert'))
      .toHaveTextContent(`There is no workflow "${backend.workflows[0]!.id}".`);
    await expect.element(canvas().getByText(HINT)).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
    await toolbar().getByRole('button', {name: 'Column'}).click();

    await expect.element(card('New column')).toBeVisible();
    await expect.element(canvas().getByRole('alert')).not.toBeInTheDocument();
    await expect.element(canvas().getByText(HINT)).toBeVisible();
  });

  it('picks a column it adds, for you to name, but not one you pick', async () => {
    await openEditor();

    await card('Review').click();
    await expect
      .element(inspector('Review').getByRole('textbox', {name: 'Name'}))
      .not.toHaveFocus();
    await toolbar().getByRole('button', {name: 'Column'}).click();

    await expect
      .element(inspector('New column').getByRole('textbox', {name: 'Name'}))
      .toHaveFocus();
  });

  it('shows a transition picked with who moves it and where it goes', async () => {
    await openEditor();

    await canvas()
      .getByRole('button', {name: 'Changes requested, What to fix'})
      .click();

    await expect
      .element(
        inspector('Changes requested').getByRole('textbox', {name: 'Name'}),
      )
      .toHaveValue('Changes requested');
    await expect
      .element(inspector('Changes requested'))
      .toMatchTextContent(/^ReviewIn progressMoved by/);
  });

  it('renames a column from the inspector’s title, on the canvas too', async () => {
    const {backend} = await openEditor();

    await card('Review').click();
    await inspector('Review')
      .getByRole('textbox', {name: 'Name'})
      .fill('Code review');
    await userEvent.keyboard('{Enter}');

    await expect.element(card('Code review')).toBeVisible();
    await expect.element(inspector('Code review')).toBeVisible();
    expect(
      backend.calls
        .filter(c => c.path === 'workflows.columns.updateColumn')
        .map(c => c.input),
    ).toEqual([
      {
        id: backend.columns.find(c => c.name === 'Code review')!.id,
        name: 'Code review',
      },
    ]);
  });

  it('says why a name is refused under the title, until another is picked', async () => {
    await openEditor();

    await card('Review').click();
    await inspector('Review').getByRole('textbox', {name: 'Name'}).fill(' ');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(inspector('Review').getByRole('alert'))
      .toHaveTextContent('A column needs a name.');
    await card('Done').click();

    await expect
      .element(inspector('Done').getByRole('alert'))
      .not.toBeInTheDocument();
  });

  it('shows why the picked column can’t go, until another is picked', async () => {
    await openEditor(withTask, boardOf);

    await card('Todo').click();
    await inspector('Todo').getByRole('button', {name: 'Remove Todo'}).click();
    await expect
      .element(inspector('Todo').getByRole('alert'))
      .toHaveTextContent(
        'Work items are in that column. Move them out before removing it.',
      );
    await card('Done').click();
    await expect
      .element(inspector('Done').getByRole('alert'))
      .not.toBeInTheDocument();
    await card('Todo').click();

    await expect.element(inspector('Todo')).toBeVisible();
    await expect
      .element(inspector('Todo').getByRole('alert'))
      .not.toBeInTheDocument();
    await expect.element(card('Todo')).toBeVisible();
  });

  it('starts another workflow opened with nothing picked, at its own fit', async () => {
    const {backend, history} = await openEditor(async b => {
      const made = await b.api.workflows.createWorkflow({name: 'Review heavy'});
      await b.api.workflows.columns.addColumn({
        workflowId: made.id,
        name: 'Todo',
        x: 600,
        y: 0,
      });
    });

    await card('Review').click();
    await expect.element(inspector('Review')).toBeVisible();
    const other = backend.workflows.find(w => w.name === 'Review heavy')!;
    history.push(`/workflows/${other.id}`);

    await expect.element(bar()).toHaveTextContent('Review heavysaved workflow');
    await expect.element(card('Review')).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
    // At its own fit: its one column 40px in from the left.
    await expect
      .poll(
        () =>
          card('Todo').element().getBoundingClientRect().left -
          canvas().element().getBoundingClientRect().left,
      )
      .toBe(40);
  });

  it('renames the saved workflow by the name typed', async () => {
    const {backend} = await openEditor();

    await toolbar().getByRole('button', {name: 'Rename'}).click();
    const dialog = page.getByRole('dialog', {name: 'Rename workflow'});
    await expect
      .element(dialog.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('Default');
    await dialog.getByRole('textbox', {name: 'Name'}).fill('Standard');
    await dialog.getByRole('button', {name: 'Rename'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(bar()).toHaveTextContent('Standardsaved workflow');
    expect(
      backend.calls
        .filter(c => c.path === 'workflows.renameWorkflow')
        .map(c => c.input),
    ).toEqual([{id: backend.workflows[0]!.id, name: 'Standard'}]);
  });

  it('removes the saved workflow once you say so, and goes to the workflows', async () => {
    const {backend, history} = await openEditor();
    const id = backend.workflows[0]!.id;

    await toolbar().getByRole('button', {name: 'Remove'}).click();
    await page
      .getByRole('alertdialog', {name: 'Remove Default?'})
      .getByRole('button', {name: 'Remove workflow'})
      .click();

    await expect.poll(() => history.location.pathname).toBe('/workflows');
    expect(
      backend.calls
        .filter(c => c.path === 'workflows.removeWorkflow')
        .map(c => c.input),
    ).toEqual([{id}]);
  });

  it('saves a board as a new workflow by the name typed, and opens it', async () => {
    const {backend, history} = await openEditor(withTask, boardOf);
    const task = backend.tasks[0]!;

    await toolbar().getByRole('button', {name: 'Save as workflow'}).click();
    const dialog = page.getByRole('dialog', {name: 'Save as workflow'});
    await expect
      .element(dialog.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('');
    await dialog.getByRole('textbox', {name: 'Name'}).fill('Google flow');
    await dialog.getByRole('button', {name: 'Save workflow'}).click();

    await expect
      .poll(() => backend.workflows.find(w => w.name === 'Google flow'))
      .toBeDefined();
    const saved = backend.workflows.find(w => w.name === 'Google flow')!;
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${saved.id}`);
    expect(
      backend.calls
        .filter(c => c.path === 'tasks.board.saveAsWorkflow')
        .map(c => c.input),
    ).toEqual([{taskId: task.id, name: 'Google flow'}]);
  });
});
