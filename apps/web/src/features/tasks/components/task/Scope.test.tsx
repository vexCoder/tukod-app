import type {ScopePlace} from '@tukod/ui';
import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {renderComponent} from '@/testing/render-component';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {callsTo, type Seeded, seedTask, WithTask} from '../../testing/seed';
import {OneEditAtATime} from '../EditInPlace';
import {Scope} from './Scope';

const USERS: ScopePlace = {
  number: 1,
  scope: 'api',
  module: 'users/',
  changes: 'Adds a Google ID',
  impact: 'high',
  notes: 'Every sign-in reads it',
};
const BUTTON: ScopePlace = {
  ...USERS,
  number: 2,
  scope: 'web',
  module: 'sign-in/',
  impact: 'low',
};

/** TUK-1's scope, with these places and this left out. */
async function open(
  {scope = [USERS, BUTTON], leftOut = ''} = {},
  cancelled = false,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    const id = seeded.taskId;
    await b.api.tasks.updateTask({id, scope, leftOut});
    if (cancelled) await b.api.tasks.cancelTask({id});
    b.calls.splice(0);
    return (
      <WithTask taskId={id}>
        {({task}) => (
          <ReadOnly value={lockedBy(task)}>
            <OneEditAtATime>
              <Scope task={task} />
            </OneEditAtATime>
          </ReadOnly>
        )}
      </WithTask>
    );
  });
  await expect.element(page.getByRole('region', {name: 'Scope'})).toBeVisible();
  return {...mounted, ...seeded};
}

const modules = () =>
  page
    .getByRole('link')
    .elements()
    .map(link => link.textContent);

describe('Scope', () => {
  it('lists its places, each going to its own page', async () => {
    const {projectId, taskId} = await open();

    expect(modules()).toEqual(['users/', 'sign-in/']);
    await expect
      .element(page.getByRole('link', {name: 'sign-in/'}))
      .toHaveAttribute(
        'href',
        `/projects/${projectId}/tasks/${taskId}/scope/2`,
      );
  });

  it('goes to a new place’s page to add one', async () => {
    const {history, projectId, taskId} = await open();

    await page.getByRole('button', {name: 'Add place'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/scope/new`);
  });

  it('removes one, and says why when it is refused', async () => {
    const {backend, taskId} = await open();

    await page.getByRole('button', {name: 'Remove S1'}).click();
    await expect.poll(modules).toEqual(['sign-in/']);
    expect(callsTo(backend, 'tasks.updateTask')).toEqual([
      {id: taskId, scope: [BUTTON]},
    ]);

    backend.tasks.splice(0, 1);
    await page.getByRole('button', {name: 'Remove S2'}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
  });

  it('says what it leaves out, once that is written', async () => {
    const {backend, taskId} = await open();

    await page.getByRole('button', {name: 'Say what it doesn’t do'}).click();
    await page.getByRole('textbox', {name: 'Left out'}).fill('GitHub');
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByText('GitHub')).toBeVisible();
    expect(callsTo(backend, 'tasks.updateTask')).toEqual([
      {id: taskId, leftOut: 'GitHub'},
    ]);
  });

  it('says there is nothing yet with no places', async () => {
    await open({scope: []});

    await expect
      .element(
        page.getByText(
          'Nothing yet. Its agent fills it in before it changes any code.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Add place'}))
      .toBeVisible();
  });

  it('only reads on a cancelled task', async () => {
    await open({leftOut: 'GitHub'}, true);

    expect(modules()).toEqual(['users/', 'sign-in/']);
    await expect.element(page.getByText('GitHub')).toBeVisible();
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});
