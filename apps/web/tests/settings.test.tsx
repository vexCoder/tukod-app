import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';
import {usePlaces} from '@/stores/places';

// The design's window.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const root = document.documentElement;
const bar = () => page.getByRole('banner');
const sidebar = () => page.getByRole('navigation', {name: 'Settings pages'});
const main = () => page.getByRole('main');
const opened = (name: string) => main().getByRole('region', {name});
const DEFAULT_ROOT = 'C:\\Users\\you\\AppData\\Roaming\\tukod\\worktrees';

/** Opens a page of Settings from its sidebar. */
async function go(name: string) {
  await sidebar()
    .getByRole('link', {name: new RegExp(`^${name}`)})
    .click();
  await expect
    .element(bar().getByRole('heading', {level: 1, name}))
    .toBeVisible();
}

describe('Settings', () => {
  it('opens on Agents, with its own sidebar and no chat', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      usePlaces.getState().setLastProject(projectId);
      return '/settings';
    });

    await expect
      .element(bar())
      .toMatchTextContent(
        /Agentsthe defaults every chat and named agent starts from, in every project/,
      );
    await expect
      .element(sidebar())
      .toHaveTextContent('SettingsCodingAgents2FoldersAppAppearanceAbout');
    await expect
      .element(sidebar().getByRole('link', {name: /^Agents/}))
      .toHaveAttribute('aria-current', 'page');
    expect(
      main()
        .getByRole('listitem')
        .elements()
        .map(r => r.querySelector('button')?.textContent),
    ).toEqual(['Claude Code', 'Antigravity']);
    await expect
      .element(bar().getByRole('button', {name: 'Chat'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('link', {name: 'Turns'}))
      .not.toBeInTheDocument();
  });

  it('saves a coding agent’s default for every chat and agent after', async () => {
    const {backend} = await renderApp('/settings');

    await main()
      .getByRole('button', {name: 'Antigravity', exact: true})
      .click();
    await opened('Antigravity').getByRole('combobox', {name: 'Model'}).click();
    await page.getByRole('option', {name: 'Gemini 4 Carbon'}).click();
    await opened('Antigravity').getByRole('button', {name: 'Save'}).click();

    await expect
      .element(main().getByRole('listitem').nth(1))
      .toMatchTextContent(/Gemini 4 Carbon/);
    const [, antigravity] = await backend.api.codingAgents.listAgents({});
    expect(antigravity!.defaults).toEqual({
      mode: null,
      model: 'gemini-4-carbon',
      effort: null,
      autoCompact: null,
    });
  });

  it('says what to do about a coding agent that isn’t signed in, beside one that is', async () => {
    await renderApp('/settings', b => b.signOut('claude-code'));

    await expect
      .element(sidebar().getByRole('img', {name: "An agent isn't signed in"}))
      .toBeVisible();
    await main()
      .getByRole('button', {name: 'Claude Code', exact: true})
      .click();

    await expect
      .element(opened('Claude Code'))
      .toMatchTextContent(/Not signed inLog in to Claude Code first/);
    await expect
      .element(opened('Claude Code').getByRole('combobox'))
      .not.toBeInTheDocument();
    await main()
      .getByRole('button', {name: 'Antigravity', exact: true})
      .click();
    await expect
      .element(opened('Antigravity').getByRole('combobox', {name: 'Model'}))
      .toBeVisible();
  });

  it('changes the theme, text size and motion for the whole app at once, and keeps them', async () => {
    // Opened by its address: in this test browser, a view transition after
    // a click on a router link closes the page, so the cross-fade isn't clicked into here.
    const {backend, screen} = await renderApp('/settings?page=appearance');
    await expect
      .element(bar())
      .toMatchTextContent(/Appearancefor every project/);

    await main().getByRole('radio', {name: 'Wove'}).click();
    await main().getByRole('radio', {name: 'Large'}).click();
    await main().getByRole('switch', {name: 'Reduce motion'}).click();

    await expect.poll(() => root.dataset['theme']).toBe('wove');
    await expect.poll(() => root.dataset['textSize']).toBe('large');
    await expect.poll(() => root.dataset['motion']).toBe('reduce');
    // Every screen's colours and type follow, the sidebar's too, and the
    // browser's own parts, like scrollbars, are light.
    expect(getComputedStyle(root).colorScheme).toBe('light');
    expect(getComputedStyle(document.body).backgroundColor).toBe(
      'rgb(243, 240, 233)',
    );
    expect(getComputedStyle(sidebar().element()).borderRightColor).toBe(
      'rgb(220, 214, 202)',
    );
    expect(
      getComputedStyle(sidebar().getByRole('link', {name: 'Folders'}).element())
        .fontSize,
    ).toBe('14px');
    expect(backend.settings).toMatchObject({
      theme: 'wove',
      textSize: 'large',
      reduceMotion: true,
    });

    // Opened again, on another screen, tukod starts as it was left.
    await screen.unmount();
    expect(root.dataset['theme']).toBeUndefined();
    const again = await renderApp('/workflows', b =>
      Object.assign(b.settings, backend.settings),
    );
    await expect.poll(() => root.dataset['theme']).toBe('wove');
    expect([root.dataset['textSize'], root.dataset['motion']]).toEqual([
      'large',
      'reduce',
    ]);
    expect(
      again.backend.calls.filter(c => c.path === 'settings.getSettings'),
    ).toHaveLength(1);
  });

  it('moves new tasks’ folders, refusing one in a project, and puts them back', async () => {
    const {backend} = await renderApp('/settings?page=folders', b => {
      withProject(b, 'linkhq');
      b.picks.push('W:\\work\\linkhq\\.trees', 'D:\\worktrees');
    });
    await expect
      .element(bar())
      .toMatchTextContent(/Folderswhere tukod keeps tasks' worktrees/);
    const worktrees = () => opened('Worktrees');
    const change = () => worktrees().getByRole('button', {name: 'Change…'});

    await change().click();
    await expect
      .element(worktrees().getByRole('alert'))
      .toHaveTextContent('Pick a folder outside your projects.');
    await change().click();

    await expect
      .element(worktrees())
      .toHaveTextContent(
        `WorktreesD:\\worktreesChange…Reset to defaultDefault: ${DEFAULT_ROOT}A change applies to new tasks. Existing tasks keep their folders.`,
      );
    expect((await backend.api.settings.getSettings()).worktreeRoot).toBe(
      'D:\\worktrees',
    );

    await worktrees().getByRole('button', {name: 'Reset to default'}).click();

    await expect
      .element(worktrees())
      .toHaveTextContent(
        `Worktrees${DEFAULT_ROOT}Change…A change applies to new tasks. Existing tasks keep their folders.`,
      );
    expect((await backend.api.settings.getSettings()).worktreeRoot).toBe(
      DEFAULT_ROOT,
    );
  });

  it('says what tukod and its coding agents are, shows the database, and copies it all', async () => {
    const copy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    const {backend} = await renderApp('/settings', b => {
      Object.assign(b.codingAgents[1]!, {
        status: 'missing',
        problem: 'spawn agy ENOENT',
        options: null,
        readAt: null,
        version: null,
      });
    });
    await go('About');

    expect(
      main()
        .getByRole('region')
        .elements()
        .map(r => r.textContent),
    ).toEqual([
      'tukod0.1.0',
      'DatabaseC:\\Users\\you\\AppData\\Roaming\\tukod\\tukod.dbShow in folder',
      'CCClaude Codeclaude-agent-acp 0.113.0',
      'AGAntigravitynot installed',
    ]);
    await main().getByRole('button', {name: 'Show in folder'}).click();
    await main().getByRole('button', {name: 'Copy all'}).click();

    await expect
      .poll(() => backend.shownInFolder)
      .toEqual(['C:\\Users\\you\\AppData\\Roaming\\tukod\\tukod.db']);
    expect(copy.mock.calls).toEqual([
      [
        'tukod 0.1.0\nDatabase C:\\Users\\you\\AppData\\Roaming\\tukod\\tukod.db\nClaude Code claude-agent-acp 0.113.0\nAntigravity not installed',
      ],
    ]);
  });
});
