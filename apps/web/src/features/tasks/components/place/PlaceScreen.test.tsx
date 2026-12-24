import {useParams} from '@tanstack/react-router';
import type {ScopePlace} from '@tukod/ui';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, type Seeded, seedTask} from '../../testing/seed';
import {PlaceScreen} from './PlaceScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const USERS: ScopePlace = {
  number: 1,
  scope: 'api',
  module: 'users/',
  changes: 'Adds a Google ID',
  impact: 'high',
  notes: 'Every sign-in reads it',
};
const AUTH: ScopePlace = {
  number: 2,
  scope: 'api',
  module: 'auth/',
  changes: 'Adds the client',
  impact: 'medium',
  notes: '',
};
const BUTTON: ScopePlace = {
  number: 3,
  scope: 'web',
  module: 'sign-in/',
  changes: 'Adds the button',
  impact: 'low',
  notes: '',
};

/** The page of that place in TUK-1's scope, once `more` has happened to it. */
async function open(
  place: number | 'new',
  more?: (b: FakeBackend, seeded: Seeded) => unknown,
  scope = [USERS, AUTH, BUTTON],
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    const {projectId, taskId} = seeded;
    await b.api.tasks.updateTask({id: taskId, scope});
    await more?.(b, seeded);
    b.calls.splice(0);
    return {
      ui: <Shown projectId={projectId} taskId={taskId} />,
      route: '/projects/$projectId/tasks/$taskId/scope/$place',
      path: `/projects/${projectId}/tasks/${taskId}/scope/${place}`,
    };
  });
  await expect
    .element(page.getByRole('link', {name: /^Back to /}))
    .toBeVisible();
  const at = `/projects/${seeded.projectId}/tasks/${seeded.taskId}/scope`;
  return {...mounted, ...seeded, at};
}

/** The page at the place its address names, as its route hands it over. */
function Shown(ids: {projectId: string; taskId: string}) {
  const {place} = useParams({strict: false}) as {place: string};
  return (
    <PlaceScreen {...ids} place={place === 'new' ? place : Number(place)} />
  );
}

const heading = () => page.getByRole('heading', {level: 1});
const field = (name: string) => page.getByRole('textbox', {name});
const property = (name: string) =>
  page
    .getByRole('complementary', {name: 'Properties'})
    .getByRole('region', {name});
const impact = () => property('Impact').getByRole('combobox', {name: 'Impact'});
const saved = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.updateTask').map(
    input => (input as {scope: ScopePlace[]}).scope,
  );

describe('PlaceScreen', () => {
  it('shows the place’s key, what changes there and its notes, beside its app, impact and task', async () => {
    await open(1);

    await expect.element(heading()).toHaveTextContent('users/');
    await expect.element(page.getByText('TUK-1-S1')).toBeVisible();
    await expect
      .element(page.getByRole('region', {name: 'Changes'}))
      .toHaveTextContent('ChangesAdds a Google ID');
    await expect
      .element(page.getByRole('region', {name: 'Notes'}))
      .toHaveTextContent('NotesEvery sign-in reads it');
    await expect.element(property('Scope')).toHaveTextContent('Scopeapi');
    await expect.element(impact()).toHaveTextContent('High');
    await expect
      .element(property('Task').getByRole('link', {name: 'TUK-1'}))
      .toBeVisible();
  });

  it('goes back to the task’s scope', async () => {
    const {history, projectId, taskId} = await open(1);

    await page.getByRole('link', {name: 'Back to TUK-1'}).click();

    await expect
      .poll(() => history.location.href)
      .toBe(`/projects/${projectId}/tasks/${taskId}?tab=scope`);
  });

  it('changes only that place’s module, app, changes and notes', async () => {
    const {backend} = await open(2);

    await page.getByRole('button', {name: 'Edit module'}).click();
    await field('Module').fill('auth/google/');
    await userEvent.keyboard('{Enter}');
    await expect.element(heading()).toHaveTextContent('auth/google/');
    await page.getByRole('button', {name: 'Edit scope'}).click();
    await field('Scope').fill('server');
    await userEvent.keyboard('{Enter}');
    await expect.element(property('Scope')).toHaveTextContent('Scopeserver');
    await page.getByText('Adds the client').dblClick();
    await field('Changes').fill('Adds two clients');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('Adds two clients')).toBeVisible();
    await page.getByRole('button', {name: 'Add notes'}).click();
    await field('Notes').fill('Shared');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('Shared')).toBeVisible();

    const now = {...AUTH, module: 'auth/google/'};
    expect(saved(backend)).toEqual([
      [USERS, now, BUTTON],
      [USERS, {...now, scope: 'server'}, BUTTON],
      [USERS, {...now, scope: 'server', changes: 'Adds two clients'}, BUTTON],
      [
        USERS,
        {
          ...now,
          scope: 'server',
          changes: 'Adds two clients',
          notes: 'Shared',
        },
        BUTTON,
      ],
    ]);
  });

  it('refuses a blank module, app or changes', async () => {
    const {backend} = await open(2);

    for (const [name, why] of [
      ['Module', 'It needs a folder or a file.'],
      ['Scope', 'It needs an app or a repo.'],
      ['Changes', 'It needs what changes there.'],
    ] as const) {
      await page
        .getByRole('button', {name: `Edit ${name.toLowerCase()}`})
        .click();
      await field(name).fill(' ');
      await userEvent.keyboard('{Enter}');
      await expect.element(page.getByRole('alert')).toHaveTextContent(why);
      await userEvent.keyboard('{Escape}');
    }
    expect(saved(backend)).toEqual([]);
  });

  it('keeps its number and its page when its impact changes', async () => {
    const {backend, history, at} = await open(3);

    await impact().click();
    await page.getByRole('option', {name: 'High'}).click();

    await expect.element(impact()).toHaveTextContent('High');
    await expect.element(heading()).toHaveTextContent('sign-in/');
    expect(history.location.pathname).toBe(`${at}/3`);
    expect(saved(backend)).toEqual([
      [USERS, AUTH, {...BUTTON, impact: 'high'}],
    ]);
    // It could break as much as the first now, and is still S3.
    expect(backend.tasks[0]!.scope.map(place => place.number)).toEqual([
      1, 3, 2,
    ]);
  });

  it('keeps what is being typed when its agent changes the scope, and saves it on the same place', async () => {
    const {backend, taskId} = await open(2);
    await page.getByRole('button', {name: 'Add notes'}).click();
    await field('Notes').fill('Shared');

    const roles = {...USERS, number: 4, module: 'roles/'};
    const auth = {...AUTH, changes: 'Adds three clients'};
    await backend.api.tasks.updateTask({
      id: taskId,
      scope: [roles, USERS, auth],
    });
    await expect.element(page.getByText('Adds three clients')).toBeVisible();
    await expect.element(field('Notes')).toHaveValue('Shared');
    backend.calls.splice(0);
    await userEvent.keyboard('{Enter}');

    await expect.element(field('Notes')).not.toBeInTheDocument();
    expect(saved(backend)).toEqual([
      [roles, USERS, {...auth, notes: 'Shared'}],
    ]);
  });

  it('says there is no such place', async () => {
    await open(7);
    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no S7'}))
      .toBeVisible();
  });

  it('says the task is gone', async () => {
    await open(1, b => {
      b.tasks.splice(0, 1);
    });
    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
  });

  it('only reads on a cancelled task, and none can be added', async () => {
    await open(2, (b, {taskId}) => b.api.tasks.cancelTask({id: taskId}));

    await expect.element(heading()).toHaveTextContent('auth/');
    await expect.element(property('Impact')).toHaveTextContent('ImpactMedium');
    expect(impact().elements()).toEqual([]);
    expect(page.getByRole('region', {name: 'Notes'}).elements()).toEqual([]);
    expect(page.getByRole('button', {name: /^(Edit|Add)/}).elements()).toEqual(
      [],
    );
  });
});

describe('a new place', () => {
  const add = () => page.getByRole('button', {name: 'Add', exact: true});

  it('starts empty in the last one’s app, and gets the next number', async () => {
    const {backend, history, at} = await open('new');

    await expect.element(field('Module')).toHaveFocus();
    await expect.element(field('Scope')).toHaveValue('web');
    await expect.element(impact()).toHaveTextContent('Low');
    await expect.element(add()).toBeDisabled();
    await impact().click();
    await page.getByRole('option', {name: 'Medium'}).click();
    await field('Module').fill(' menu.tsx ');
    // Enter does nothing while something it needs is blank.
    await userEvent.keyboard('{Enter}');
    expect(saved(backend)).toEqual([]);
    await field('Changes').fill('Adds sign-out');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => history.location.pathname).toBe(`${at}/4`);
    await expect.element(heading()).toHaveTextContent('menu.tsx');
    expect(saved(backend)).toEqual([
      [
        USERS,
        AUTH,
        BUTTON,
        {
          scope: 'web',
          module: 'menu.tsx',
          changes: 'Adds sign-out',
          impact: 'medium',
          notes: '',
        },
      ],
    ]);
  });

  it('adds nothing on Cancel, and goes back to the scope', async () => {
    const {backend, history, projectId, taskId} = await open('new');

    await field('Module').fill('menu.tsx');
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect
      .poll(() => history.location.href)
      .toBe(`/projects/${projectId}/tasks/${taskId}?tab=scope`);
    expect(saved(backend)).toEqual([]);
  });

  it('can’t be added to a cancelled task', async () => {
    await open('new', (b, {taskId}) => b.api.tasks.cancelTask({id: taskId}));

    await expect
      .element(
        page.getByRole('heading', {name: 'Nothing can be added to TUK-1'}),
      )
      .toBeVisible();
    expect(page.getByRole('textbox').elements()).toEqual([]);
  });
});
