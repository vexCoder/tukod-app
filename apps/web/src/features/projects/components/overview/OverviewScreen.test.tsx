import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useChatDock} from '@/stores/chat-dock';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {OverviewScreen} from './OverviewScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const REPO = 'W:\\work\\tukod';

/** tukod's overview, once `seed` has given it its facts. */
async function openOverview(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async b => {
    b.addRepo(REPO);
    projectId = b.addProject({name: 'tukod', path: REPO}).id;
    await seed?.(b, projectId);
    return {
      ui: <OverviewScreen projectId={projectId} />,
      route: '/projects/$projectId/overview',
      path: `/projects/${projectId}/overview`,
    };
  });
  await expect
    .element(page.getByRole('heading', {name: 'Overview'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** What tukod is, two rules and a command. */
async function someFacts(b: FakeBackend, projectId: string) {
  const set = (key: string, label: string, value: string) =>
    b.api.projects.facts.setFact({projectId, key, label, value});
  await set('project.about', 'What it is', 'Runs coding agents on a board.');
  await set('rule.one-line', 'Commit messages are one line', 'No body.');
  await set('rule.never-call-xero', 'Never call Xero', 'It is production.');
  // Wrapped in backticks, the way an agent may write it.
  await set('command.build', '`pnpm build`', 'Builds every package.');
}

const section = (name: string) => page.getByRole('region', {name, exact: true});
/** The fact editors open. */
const editors = () => [...document.querySelectorAll('form')];

describe('OverviewScreen', () => {
  it('shows only its title in the window bar once the project is gone', async () => {
    const {backend, queryClient} = await openOverview(someFacts);
    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .toBeVisible();

    backend.projects.splice(0, 1);
    await queryClient.invalidateQueries();

    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .not.toBeInTheDocument();

    await expect
      .element(page.getByText('you and the chat keep these'))
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'No facts yet'}))
      .not.toBeInTheDocument();
    expect(page.getByRole('region').elements()).toEqual([]);
  });

  it('says there are no facts yet while there are none', async () => {
    await openOverview();

    await expect
      .element(page.getByRole('heading', {name: 'No facts yet'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .not.toBeInTheDocument();
  });

  it('shows what it is under the project only, in no section', async () => {
    await openOverview(someFacts);

    await expect
      .element(page.getByText('Runs coding agents on a board.'))
      .toBeVisible();
    expect(
      page
        .getByRole('region')
        .elements()
        .map(region => region.getAttribute('aria-label')),
    ).toEqual(['Rules', 'Commands']);
    await expect
      .element(page.getByRole('link', {name: 'All 4 facts'}))
      .toBeVisible();
  });

  it('shows a command by the command itself, as code, and what it does under it', async () => {
    await openOverview(someFacts);

    const command = section('Commands')
      .getByText('pnpm build', {exact: true})
      .element();
    expect(getComputedStyle(command).fontFamily).toMatch(/Iosevka/);
    await expect
      .element(section('Commands').getByText('Builds every package.'))
      .toBeVisible();
    const rule = section('Rules')
      .getByText('Never call Xero', {exact: true})
      .element();
    expect(getComputedStyle(rule).fontFamily).not.toMatch(/Iosevka/);
  });

  it('opens a fact to edit in its row’s place, and closes it on Cancel', async () => {
    await openOverview(someFacts);

    await section('Rules').getByText('Never call Xero').hover();
    await page.getByRole('button', {name: 'Edit Never call Xero'}).click();

    await expect
      .element(section('Rules').getByLabelText('Name'))
      .toHaveValue('Never call Xero');
    await expect
      .element(section('Rules').getByText('It is production.'))
      .not.toBeInTheDocument();
    await section('Rules').getByRole('button', {name: 'Cancel'}).click();
    expect(editors()).toEqual([]);
    await expect
      .element(section('Rules').getByText('It is production.'))
      .toBeVisible();
  });

  it('keeps one editor open at a time', async () => {
    await openOverview(someFacts);

    await section('Rules').getByText('Never call Xero').hover();
    await page.getByRole('button', {name: 'Edit Never call Xero'}).click();
    await page.getByRole('button', {name: 'Add to Commands'}).click();

    await expect
      .element(section('Commands').getByLabelText('What it does, and when'))
      .toBeVisible();
    expect(editors()).toHaveLength(1);
    await expect
      .element(section('Rules').getByText('It is production.'))
      .toBeVisible();
  });

  it('adds to the section whose + was pressed, in its words', async () => {
    await openOverview(someFacts);

    await page.getByRole('button', {name: 'Add to Rules'}).click();

    await expect
      .element(section('Rules').getByLabelText('Name'))
      .toHaveValue('');
    await expect
      .element(section('Rules').getByRole('button', {name: 'Add', exact: true}))
      .toBeVisible();
    expect(editors()).toHaveLength(1);
  });

  it('removes a fact, and says why when it can’t', async () => {
    const {backend, projectId} = await openOverview(someFacts);

    await section('Rules').getByText('Commit messages are one line').hover();
    await page
      .getByRole('button', {name: 'Remove Commit messages are one line'})
      .click();
    await expect
      .element(section('Rules').getByText('Commit messages are one line'))
      .not.toBeInTheDocument();
    backend.facts.splice(
      backend.facts.findIndex(f => f.key === 'rule.never-call-xero'),
      1,
    );
    await section('Rules').getByText('Never call Xero').hover();
    await page.getByRole('button', {name: 'Remove Never call Xero'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The project has no fact "rule.never-call-xero".');
    expect(
      backend.calls.filter(c => c.path === 'projects.facts.removeFact'),
    ).toEqual([
      {
        path: 'projects.facts.removeFact',
        input: {projectId, key: 'rule.one-line'},
      },
      {
        path: 'projects.facts.removeFact',
        input: {projectId, key: 'rule.never-call-xero'},
      },
    ]);
  });

  it('opens the chat about a fact from its Ask the chat', async () => {
    const {projectId} = await openOverview(someFacts);

    await section('Commands').getByText('pnpm build').hover();
    await section('Commands')
      .getByRole('button', {name: 'Ask the chat'})
      .click();

    expect(useChatDock.getState().open).toBe(true);
    expect(useChatDock.getState().asking).toEqual({
      [projectId]: 'command.build',
    });
  });
});
