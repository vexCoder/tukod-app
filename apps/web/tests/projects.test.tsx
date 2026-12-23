import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderApp, withProject} from '@/testing/render-app';

const dialog = () => page.getByRole('dialog', {name: 'Add project'});
// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = 'rgb(230, 230, 232)';

/** A project's badge colour in the rail: the open one is the accent. */
function badgeOf(name: string): string {
  const link = page
    .getByRole('navigation', {name: 'Projects'})
    .getByRole('link', {name: new RegExp(`^${name}`)})
    .element();
  return getComputedStyle(link.querySelector('span:not([aria-hidden])')!)
    .backgroundColor;
}

describe('the first launch', () => {
  const welcome = () =>
    page.getByRole('heading', {name: 'Add your first project'});
  const rail = () => page.getByRole('navigation', {name: 'Projects'});

  it('asks for the first project while there is none, with no rail beside it', async () => {
    await renderApp('/');

    await expect.element(welcome()).toBeVisible();
    // React Bits' Gradient ASCII runs behind the welcome, unseen by assistive tech.
    await expect
      .poll(() =>
        document
          .querySelector('canvas[data-gradient-ascii]')
          ?.getAttribute('data-gradient-ascii'),
      )
      .toBe('running');
    expect(page.getByRole('navigation').elements()).toEqual([]);
  });

  it('opens Settings from the gear beside Minimise, and comes back from its rail', async () => {
    const {history} = await renderApp('/');
    await expect.element(welcome()).toBeVisible();
    const cells = () =>
      page
        .getByRole('banner')
        .getByRole('button')
        .elements()
        .map(cell => cell.getAttribute('aria-label'));
    expect(cells()).toEqual(['Settings', 'Minimise', 'Maximise', 'Close']);

    await page.getByRole('button', {name: 'Settings'}).click();

    await expect
      .element(page.getByRole('navigation', {name: 'Settings pages'}))
      .toBeVisible();
    expect(history.location.pathname).toBe('/settings');
    // The rail has Settings now, so the gear is gone.
    await expect
      .element(rail().getByRole('link', {name: 'Settings'}))
      .toBeVisible();
    expect(cells()).toEqual(['Minimise', 'Maximise', 'Close']);

    await rail().getByRole('link', {name: 'Home'}).click();

    await expect.element(welcome()).toBeVisible();
    expect(history.location.pathname).toBe('/');
    expect(rail().elements()).toEqual([]);
  });
});

describe('adding a project', () => {
  it('adds an existing repo with another folder, and opens it', async () => {
    const {backend, history} = await renderApp('/', b => {
      b.addRepo('W:\\work\\linkhq', ['main', 'dev']);
    });
    backend.picks.push('W:\\work\\linkhq\\src', 'W:\\docs\\linkhq');

    await page.getByRole('button', {name: 'Add project'}).first().click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();

    await expect
      .element(dialog().getByLabelText('Folder'))
      .toHaveValue('W:\\work\\linkhq');
    await expect.element(dialog().getByLabelText('Name')).toHaveValue('linkhq');
    await expect
      .element(dialog().getByText('Its tasks are LIN-1, LIN-2…'))
      .toBeVisible();

    await dialog().getByRole('button', {name: 'Add folder'}).click();
    await expect
      .element(dialog().getByRole('list', {name: 'Other folders'}))
      .toHaveTextContent('W:\\docs\\linkhq');
    await dialog().getByRole('button', {name: 'Add project'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.projects).toMatchObject([
      {
        name: 'linkhq',
        key: 'LIN',
        path: 'W:\\work\\linkhq',
        // None was asked for: it keeps the branch the repo is on.
        baseBranch: 'main',
        folders: ['W:\\docs\\linkhq'],
      },
    ]);
    const [project] = backend.projects;
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${project!.id}/tasks`);
    expect(document.querySelector('canvas[data-gradient-ascii]')).toBeNull();
    // The rail is back with the first project, and Settings on it.
    expect(page.getByRole('button', {name: 'Settings'}).elements()).toEqual([]);
    await expect.poll(() => badgeOf('linkhq')).toBe(ACCENT);
  });

  it('takes the key and name given in place of the ones made from the folder', async () => {
    const {backend} = await renderApp('/', b => b.addRepo('W:\\work\\linkhq'));
    backend.picks.push('W:\\work\\linkhq');

    await page.getByRole('button', {name: 'Add project'}).first().click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();
    await dialog().getByLabelText('Name').fill('LinkHQ');
    await dialog().getByLabelText('Key').fill('lhq');

    await expect
      .element(dialog().getByText('Its tasks are LHQ-1, LHQ-2…'))
      .toBeVisible();
    await dialog().getByRole('button', {name: 'Add project'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.projects).toMatchObject([{name: 'LinkHQ', key: 'LHQ'}]);
  });

  it('makes a new project as a git repo from a folder that is in none', async () => {
    const {backend} = await renderApp('/');
    backend.picks.push('W:\\work\\pixel-tool');

    await page.getByRole('button', {name: 'Add project'}).first().click();
    await dialog().getByRole('radio', {name: 'New project'}).click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();
    await expect
      .element(dialog().getByLabelText('Name'))
      .toHaveValue('pixel-tool');
    await dialog().getByRole('button', {name: 'Add project'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.calls.map(c => c.path)).toContain('projects.createProject');
    expect(backend.projects).toMatchObject([
      {
        name: 'pixel-tool',
        key: 'PIX',
        path: 'W:\\work\\pixel-tool',
        // None was asked for: the new repo is on git's own default.
        baseBranch: 'main',
      },
    ]);
  });

  it('says why a folder in no repo can’t be added, and adds nothing', async () => {
    const {backend} = await renderApp('/');
    backend.picks.push('W:\\work\\notes');

    await page.getByRole('button', {name: 'Add project'}).first().click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('W:\\work\\notes is not in a git repo.');
    await expect
      .element(dialog().getByRole('button', {name: 'Add project'}))
      .toBeDisabled();
    expect(backend.projects).toEqual([]);
  });

  it('says why a repo that is a project already is refused, and keeps the dialog open', async () => {
    const {backend} = await renderApp('/', b => withProject(b));
    backend.picks.push('W:\\work\\linkhq');

    await page.getByRole('button', {name: 'Add project'}).click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();
    await dialog().getByRole('button', {name: 'Add project'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('W:\\work\\linkhq is already a project.');
    expect(backend.projects).toHaveLength(1);
  });

  it('closes on Cancel, adding nothing, and opens empty again', async () => {
    const {backend} = await renderApp('/', b => b.addRepo('W:\\work\\linkhq'));
    backend.picks.push('W:\\work\\linkhq');

    await page.getByRole('button', {name: 'Add project'}).first().click();
    await dialog().getByRole('button', {name: 'Choose…'}).click();
    await expect.element(dialog().getByLabelText('Name')).toHaveValue('linkhq');
    await dialog().getByRole('button', {name: 'Cancel'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    await page.getByRole('button', {name: 'Add project'}).first().click();
    await expect.element(dialog().getByLabelText('Name')).toHaveValue('');
    expect(backend.projects).toEqual([]);
  });
});

describe('opening the app', () => {
  it('opens at the project last open', async () => {
    const first = await renderApp('/', b => {
      withProject(b, 'linkhq');
      withProject(b, 'pixel');
    });
    const [, pixel] = first.backend.projects;
    await page
      .getByRole('navigation', {name: 'Projects'})
      .getByRole('link', {name: 'pixel'})
      .click();
    await expect
      .poll(() => first.history.location.pathname)
      .toBe(`/projects/${pixel!.id}/tasks`);
    await first.screen.unmount();

    const again = await renderApp('/', b => {
      withProject(b, 'linkhq');
      withProject(b, 'pixel');
    });

    await expect
      .poll(() => again.history.location.pathname)
      .toBe(`/projects/${pixel!.id}/tasks`);
    await expect.poll(() => badgeOf('pixel')).toBe(ACCENT);
    expect(badgeOf('linkhq')).not.toBe(ACCENT);
  });
});

describe('removing a project', () => {
  const rail = () => page.getByRole('navigation', {name: 'Projects'});
  const confirm = () =>
    page
      .getByRole('alertdialog', {name: /^Remove /})
      .getByRole('button', {name: 'Remove project'});

  it('removes the project you are in from its badge’s menu, and opens the next at the page last open there', async () => {
    const {backend, history} = await renderApp('/', b => {
      withProject(b, 'linkhq');
      withProject(b, 'pixel');
    });
    const [linkhq, pixel] = backend.projects;
    // Facts was the page last open in pixel.
    await rail().getByRole('link', {name: 'pixel'}).click();
    await page
      .getByRole('navigation', {name: 'pixel pages'})
      .getByRole('link', {name: 'Facts'})
      .click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${pixel!.id}/facts`);
    await rail().getByRole('link', {name: 'linkhq'}).click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${linkhq!.id}/tasks`);

    await rail().getByRole('link', {name: 'linkhq'}).click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Remove project…'}).click();
    await confirm().click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${pixel!.id}/facts`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Facts'}))
      .toBeVisible();
    await expect
      .element(rail().getByRole('link', {name: 'linkhq'}))
      .not.toBeInTheDocument();
    expect(backend.projects.map(p => p.name)).toEqual(['pixel']);
  });

  it('opens the first launch once the last project is removed, from the Overview’s menu', async () => {
    const {backend, history} = await renderApp('/', b => {
      const {projectId} = withProject(b, 'linkhq');
      // An Overview with facts has the project's head.
      void b.api.projects.facts.setFact({
        projectId,
        key: 'command.build',
        label: 'Build',
        value: 'pnpm build',
      });
    });
    const [linkhq] = backend.projects;
    await page
      .getByRole('navigation', {name: 'linkhq pages'})
      .getByRole('link', {name: 'Overview'})
      .click();

    await page.getByRole('button', {name: 'Project actions'}).click();
    await page.getByRole('menuitem', {name: 'Remove project…'}).click();
    await confirm().click();

    await expect
      .element(page.getByRole('heading', {name: 'Add your first project'}))
      .toBeVisible();
    expect(history.location.pathname).toBe('/');
    expect(rail().elements()).toEqual([]);
    expect(backend.projects).toEqual([]);
    expect(
      backend.calls.filter(c => c.path === 'projects.removeProject'),
    ).toEqual([{path: 'projects.removeProject', input: {id: linkhq!.id}}]);
  });

  it('edits a project not open from its badge’s menu, on its Overview', async () => {
    const {backend, history} = await renderApp('/', b => {
      withProject(b, 'linkhq');
      const {projectId} = withProject(b, 'pixel');
      // An Overview with facts has the project's head.
      void b.api.projects.facts.setFact({
        projectId,
        key: 'command.build',
        label: 'Build',
        value: 'pnpm build',
      });
    });
    const [, pixel] = backend.projects;

    await rail().getByRole('link', {name: 'pixel'}).click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Edit project'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${pixel!.id}/overview`);
    const editor = page.getByRole('form', {name: 'Edit the project'});
    await expect.element(editor.getByLabelText('Name')).toHaveValue('pixel');
    await expect.element(editor.getByLabelText('Name')).toHaveFocus();
  });
});

describe('the rail', () => {
  it('marks a project whose chat is working, and one whose chat waits on you', async () => {
    await renderApp('/', b => {
      const linkhq = withProject(b, 'linkhq').projectId;
      const pixel = withProject(b, 'pixel').projectId;
      void b.api.sessions.createProjectSession({projectId: pixel});
      void b.api.sessions
        .createProjectSession({projectId: linkhq})
        .then(chat => b.setStatus(chat.id, 'working'));
    });
    const rail = page.getByRole('navigation', {name: 'Projects'});

    await expect
      .element(rail.getByRole('link', {name: 'linkhq, working'}))
      .toBeVisible();
    await expect
      .element(rail.getByRole('link', {name: 'pixel', exact: true}))
      .toBeVisible();
  });

  it('says when a project’s chat waits on you, over another that works', async () => {
    const {backend} = await renderApp('/', b => {
      const linkhq = withProject(b, 'linkhq').projectId;
      void b.api.sessions
        .createProjectSession({projectId: linkhq})
        .then(chat => b.setStatus(chat.id, 'working'));
      void b.api.sessions
        .createProjectSession({projectId: linkhq})
        .then(chat => b.setStatus(chat.id, 'waiting'));
    });

    await expect
      .element(
        page
          .getByRole('navigation', {name: 'Projects'})
          .getByRole('link', {name: 'linkhq, needs you'}),
      )
      .toBeVisible();
    expect(backend.sessions).toHaveLength(2);
  });
});
