import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

// The design's window.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const REPO = 'W:\\work\\tukod';

/** tukod on its Overview, once `seed` has filled it in. */
async function openOverview(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const app = await renderAppAfter(async backend => {
    backend.addRepo(REPO);
    projectId = backend.addProject({name: 'tukod', path: REPO}).id;
    await seed?.(backend, projectId);
    return `/projects/${projectId}/overview`;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Overview'}))
    .toBeVisible();
  return {...app, projectId};
}

const WHAT =
  'Wraps coding agents over ACP: a project’s tasks are planned, then worked across a board by agents.';

/** What it is, and a stack, rules, folders and commands, api labelling two. */
async function someFacts(backend: FakeBackend, projectId: string) {
  const {facts, labels} = backend.api.projects;
  const api = await labels.addLabel({projectId, name: 'api'});
  await labels.addLabel({projectId, name: 'db'});
  const set = (
    key: string,
    label: string,
    value: string,
    labelIds: string[] = [],
  ) => facts.setFact({projectId, key, label, value, labelIds});
  await set('project.about', 'What it is', WHAT);
  await set('glance.language', 'Language', 'TypeScript, strict, ESM');
  await set('glance.packages', 'Package manager', 'pnpm workspaces');
  await set(
    'rule.one-line-commits',
    'Commit messages are one line',
    'Format <type>: <summary>, in the present tense.',
  );
  await set(
    'rule.never-call-xero',
    'Never call Xero',
    'It is production: there is no sandbox.',
    [api.id],
  );
  await set('folder.desktop', 'apps/desktop', 'the Electron app');
  await set(
    'folder.routers',
    'W:\\work\\tukod\\apps\\desktop\\src\\api\\routers',
    'the routes the UI calls',
    [api.id],
  );
  await set('folder.claude', 'CLAUDE.md', 'the rules every agent reads');
  await set('command.build', 'builds every package', 'pnpm build');
  return {api};
}

const section = (name: string) => page.getByRole('region', {name});

/** Edit project, from the menu at the end of the project's name. */
async function editProject() {
  await page.getByRole('button', {name: 'Project actions'}).click();
  await page.getByRole('menuitem', {name: 'Edit project'}).click();
}

describe('the overview', () => {
  it('shows the project, what it is and its folder, then its facts by section', async () => {
    await openOverview(someFacts);

    await expect
      .element(page.getByText('you and the chat keep these'))
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .toBeVisible();
    const main = page.getByRole('main');
    await expect.element(main.getByText('TUK', {exact: true})).toBeVisible();
    await expect
      .element(main.getByText('dev', {exact: true}))
      .not.toBeInTheDocument();
    await expect.element(page.getByText(WHAT)).toBeVisible();
    await expect.element(page.getByText(REPO, {exact: true})).toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'All 9 facts'}))
      .toBeVisible();

    expect(
      page
        .getByRole('region')
        .elements()
        .map(region => region.getAttribute('aria-label')),
    ).toEqual(['Stack', 'Rules', 'Folders', 'Commands']);
    await expect
      .element(section('Stack'))
      .toHaveTextContent(
        'Stack2LanguageTypeScript, strict, ESMPackage managerpnpm workspaces',
      );
    await expect
      .element(section('Rules'))
      .toHaveTextContent(
        'Rules2Commit messages are one lineAsk the chatFormat <type>: <summary>, in the present tense.Never call XeroapiAsk the chatIt is production: there is no sandbox.',
      );
    await expect
      .element(section('Commands'))
      .toHaveTextContent('Commands1builds every packageAsk the chatpnpm build');
  });

  it('shows the folders as the repo’s tree, open, each with what it is for and its labels', async () => {
    await openOverview(someFacts);
    const tree = page.getByRole('tree', {name: 'Folders'});

    expect(
      tree
        .getByRole('treeitem')
        .elements()
        .map(item => item.querySelector('[class*="font-mono"]')?.textContent),
    ).toEqual(['apps/', 'desktop/', 'src/api/routers/', 'CLAUDE.md']);
    await expect
      .element(tree.getByRole('treeitem', {name: /^desktop\//}))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(tree.getByRole('treeitem', {name: /^src\/api\/routers\//}))
      .toHaveTextContent('src/api/routers/the routes the UI callsapi');
    await expect
      .element(tree.getByRole('treeitem', {name: /^CLAUDE\.md/}))
      .toHaveTextContent('CLAUDE.mdthe rules every agent reads');
  });

  it('shows the stack’s facts by label, each value edited and removed on its own', async () => {
    const {backend} = await openOverview(async (b, id) => {
      const {api} = await someFacts(b, id);
      const set = (
        key: string,
        label: string,
        value: string,
        labelIds: string[] = [],
      ) =>
        b.api.projects.facts.setFact({
          projectId: id,
          key,
          label,
          value,
          labelIds,
        });
      await set('glance.framework-nest', 'Framework', 'NestJS 10', [api.id]);
      await set('glance.language-py', 'language', 'Python 3.14');
      await set('glance.framework-ng', 'Framework', 'Angular 20.3');
    });
    const stack = section('Stack');
    const rows = () =>
      stack
        .getByRole('group')
        .elements()
        .map(row => row.textContent);

    await expect.element(stack.getByText('5', {exact: true})).toBeVisible();
    expect(rows()).toEqual([
      'LanguageTypeScript, strict, ESMPython 3.14',
      'Package managerpnpm workspaces',
      'FrameworkNestJS 10apiAngular 20.3',
    ]);
    await stack.getByText('NestJS 10').hover();
    await stack
      .getByRole('button', {name: 'Edit Framework: NestJS 10'})
      .click();
    await expect.element(stack.getByText('Angular 20.3')).toBeVisible();
    await stack.getByLabelText('Value').fill('NestJS 11');
    await stack.getByRole('button', {name: 'Save'}).click();
    await expect.element(stack.getByText('NestJS 11')).toBeVisible();
    await stack.getByText('Python 3.14').hover();
    await stack
      .getByRole('button', {name: 'Remove Language: Python 3.14'})
      .click();

    await expect
      .poll(rows)
      .toEqual([
        'LanguageTypeScript, strict, ESM',
        'Package managerpnpm workspaces',
        'FrameworkNestJS 11apiAngular 20.3',
      ]);
    expect(
      backend.facts.filter(f => f.key.startsWith('glance')).map(f => f.value),
    ).toEqual([
      'TypeScript, strict, ESM',
      'pnpm workspaces',
      'NestJS 11',
      'Angular 20.3',
    ]);
  });

  it('edits the project’s name and what it is in place, its key fixed', async () => {
    const {backend, projectId} = await openOverview(someFacts);

    await editProject();
    const editor = page.getByRole('form', {name: 'Edit the project'});
    await expect.element(editor.getByLabelText('Name')).toHaveFocus();
    await expect.element(editor.getByLabelText('Key')).toHaveValue('TUK');
    await expect
      .element(editor.getByLabelText('Key'))
      .toHaveAttribute('readonly');
    await expect
      .element(editor.getByLabelText('Base branch'))
      .not.toBeInTheDocument();
    await expect
      .element(editor.getByText('Its tasks are named by it'))
      .toBeVisible();
    await expect
      .element(
        editor.getByText('The folder and its other folders are on Folders'),
      )
      .toBeVisible();
    await editor.getByLabelText('Name').fill('tukod app');
    await editor
      .getByLabelText('What it is')
      .fill('Runs coding agents on a board.');
    await editor.getByRole('button', {name: 'Save'}).click();

    await expect.element(editor).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {name: 'tukod app'}))
      .toBeVisible();
    await expect
      .element(page.getByText('Runs coding agents on a board.'))
      .toBeVisible();
    expect(backend.projects[0]).toMatchObject({name: 'tukod app', key: 'TUK'});
    expect(backend.facts.find(f => f.key === 'project.about')).toMatchObject({
      projectId,
      label: 'What it is',
      value: 'Runs coding agents on a board.',
      position: 1,
    });
  });

  it('writes down what it is when nothing says so yet', async () => {
    const {backend, projectId} = await openOverview(async (b, id) =>
      b.api.projects.facts.setFact({
        projectId: id,
        key: 'command.build',
        label: 'Build',
        value: 'pnpm build',
      }),
    );

    await expect.element(page.getByText('What it is')).not.toBeInTheDocument();
    await editProject();
    await page.getByLabelText('What it is').fill('Short links for the team.');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByText('Short links for the team.'))
      .toBeVisible();
    expect(backend.facts.find(f => f.key === 'project.about')).toMatchObject({
      projectId,
      label: 'What it is',
      value: 'Short links for the team.',
      labelIds: [],
    });
    expect(backend.calls.map(c => c.path)).not.toContain(
      'projects.updateProject',
    );
  });

  it('says why a blank name is refused, under it, and keeps the editor open', async () => {
    const {backend} = await openOverview(someFacts);

    await editProject();
    await page.getByLabelText('Name').fill(' ');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('A project needs a name.');
    await expect
      .element(page.getByLabelText('Name'))
      .toHaveAttribute('aria-invalid', 'true');
    expect(backend.projects[0]!.name).toBe('tukod');
  });

  it('gives up editing the project with Esc, changing nothing', async () => {
    const {backend} = await openOverview(someFacts);

    await editProject();
    await page.getByLabelText('Name').fill('other');
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('heading', {name: 'tukod'}))
      .toBeVisible();
    expect(backend.calls.map(c => c.path)).not.toContain(
      'projects.updateProject',
    );
  });

  it('edits a rule in place: its words, why and labels', async () => {
    const {backend, api} = await openOverviewWithApi();

    await section('Rules').getByText('Never call Xero').hover();
    await page.getByRole('button', {name: 'Edit Never call Xero'}).click();
    await expect
      .element(
        page.getByText(
          'A short name, 2–5 words; the rule and its why go below.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByLabelText('The rule, and why'))
      .toHaveFocus();
    await page.getByLabelText('Name').fill('Never call Xero from tests');
    await page
      .getByLabelText('The rule, and why')
      .fill('A call moves real money.');
    await page.getByRole('button', {name: 'Remove api'}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(section('Rules'))
      .toHaveTextContent(
        'Rules2Commit messages are one lineAsk the chatFormat <type>: <summary>, in the present tense.Never call Xero from testsAsk the chatA call moves real money.',
      );
    expect(
      backend.facts.find(f => f.key === 'rule.never-call-xero'),
    ).toMatchObject({
      label: 'Never call Xero from tests',
      value: 'A call moves real money.',
      labelIds: [],
    });
    expect(api).toBeDefined();
  });

  it('adds a rule from its section’s +, under a key made from its words', async () => {
    const {backend, projectId} = await openOverview(someFacts);

    await page.getByRole('button', {name: 'Add to Rules'}).click();
    await expect.element(page.getByLabelText('Name')).toHaveFocus();
    await page.getByLabelText('Name').fill('Branches come from dev');
    await page
      .getByLabelText('The rule, and why')
      .fill('Every change is a branch cut from dev.');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(section('Rules'))
      .toHaveTextContent(
        'Rules3Commit messages are one lineAsk the chatFormat <type>: <summary>, in the present tense.Never call XeroapiAsk the chatIt is production: there is no sandbox.Branches come from devAsk the chatEvery change is a branch cut from dev.',
      );
    expect(backend.facts.at(-1)).toMatchObject({
      projectId,
      key: 'rule.branches-come-from-dev',
      label: 'Branches come from dev',
      value: 'Every change is a branch cut from dev.',
      labelIds: [],
    });
  });

  it('shows the people already written down, and adds one with what they do and their labels', async () => {
    const {backend, projectId} = await openOverview(async (b, id) => {
      await someFacts(b, id);
      await b.api.projects.facts.setFact({
        projectId: id,
        key: 'people.will',
        label: 'Will',
        value: 'Product owner.',
      });
    });
    const people = section('People');

    await expect.element(people.getByText('Product owner.')).toBeVisible();
    await expect.element(people.getByText('Add person')).toBeVisible();
    await people.getByRole('button', {name: 'Add person'}).click();
    await people.getByLabelText('Name').fill('Josh');
    await people.getByLabelText('What they do').fill('Runs the deploys.');
    await people.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(people)
      .toHaveTextContent(
        'People2Add personWillAsk the chatProduct owner.JoshAsk the chatRuns the deploys.',
      );
    expect(backend.facts.at(-1)).toMatchObject({
      projectId,
      key: 'people.josh',
      label: 'Josh',
      value: 'Runs the deploys.',
    });
  });

  it('adds a folder from the folders’ +, into the tree', async () => {
    const {backend} = await openOverview(someFacts);

    await page.getByRole('button', {name: 'Add to Folders'}).click();
    await page.getByLabelText('Folder', {exact: true}).fill('apps/web');
    await page.getByLabelText('What it is for').fill('the screens');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(
        page
          .getByRole('tree', {name: 'Folders'})
          .getByRole('treeitem', {name: /^web\//}),
      )
      .toHaveTextContent('web/the screens');
    expect(backend.facts.at(-1)).toMatchObject({
      key: 'folder.apps-web',
      label: 'apps/web',
      value: 'the screens',
    });
  });

  it('removes a fact from its section', async () => {
    const {backend} = await openOverview(someFacts);

    await section('Stack').getByText('pnpm workspaces').hover();
    await page
      .getByRole('button', {name: 'Remove Package manager: pnpm workspaces'})
      .click();

    await expect
      .element(section('Stack'))
      .toHaveTextContent('Stack1LanguageTypeScript, strict, ESM');
    expect(backend.facts.map(f => f.key)).not.toContain('glance.packages');
  });

  it('drops a fact into the chat’s composer from its Ask the chat, and asks about it', async () => {
    const {backend} = await openOverview(someFacts);

    await section('Rules').getByText('Never call Xero').hover();
    // Never call Xero is the second rule.
    await section('Rules')
      .getByRole('button', {name: 'Ask the chat'})
      .nth(1)
      .click();

    const dock = page.getByRole('complementary', {name: 'Chat'});
    await expect.element(dock).toBeVisible();
    await expect.element(dock.getByText('rule.never-call-xero')).toBeVisible();
    await dock.getByRole('textbox', {name: 'Message'}).fill('Why is this?');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(
        () => backend.calls.find(c => c.path === 'sessions.sendMessage')?.input,
      )
      .toMatchObject({
        text: 'Why is this?',
        view: "the fact rule.never-call-xero on the project's overview",
      });
    // The next message is about no fact: no label shows, and the page never does.
    await expect
      .element(dock.getByRole('button', {name: "Don't ask about it"}))
      .not.toBeInTheDocument();
  });

  it('goes to all the facts from the link under the project', async () => {
    const {history, projectId} = await openOverview(someFacts);

    await page.getByRole('link', {name: 'All 9 facts'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/facts`);
  });

  it('says there are no facts yet, and what to ask the chat', async () => {
    await openOverview();

    await expect
      .element(page.getByRole('heading', {name: 'No facts yet'}))
      .toBeVisible();
    await expect
      .element(page.getByText('Ask the chat to look over the repo.'))
      .toBeVisible();
    await expect
      .element(
        page.getByText('“Look over the repo and write down what you find.”'),
      )
      .toBeVisible();
  });
});

async function openOverviewWithApi() {
  let api: {id: string} | undefined;
  const app = await openOverview(async (backend, projectId) => {
    api = (await someFacts(backend, projectId)).api;
  });
  return {...app, api};
}
