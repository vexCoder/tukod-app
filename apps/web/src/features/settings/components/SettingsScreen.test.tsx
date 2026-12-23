import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderComponent} from '@/testing/render-component';
import type {SettingsPage} from '../utils/pages';
import {SettingsScreen} from './SettingsScreen';

const bar = () => page.getByRole('banner', {name: 'Window bar'});

/** Settings open on `open`. */
async function openScreen(open: SettingsPage) {
  const mounted = await renderComponent(() => <SettingsScreen page={open} />);
  await expect.element(bar().getByRole('heading', {level: 1})).toBeVisible();
  return mounted;
}

describe('SettingsScreen', () => {
  it('names each page in the window bar, with its note', async () => {
    const said: string[] = [];
    for (const open of ['agents', 'folders', 'appearance', 'about'] as const) {
      const {screen} = await openScreen(open);
      said.push(bar().element().textContent ?? '');
      await screen.unmount();
    }

    expect(said).toEqual([
      'Agentsthe defaults every chat and named agent starts from, in every project',
      "Folderswhere tukod keeps tasks' worktrees",
      'Appearancefor every project',
      'Abouttukod and its coding agents',
    ]);
  });

  it('shows the page open', async () => {
    await openScreen('agents');
    await expect
      .element(page.getByRole('list', {name: 'Coding agents'}))
      .toBeVisible();
  });

  it('shows Folders, Appearance and About as their pages', async () => {
    const shown: string[] = [];
    for (const open of ['folders', 'appearance', 'about'] as const) {
      const {screen} = await openScreen(open);
      await expect.element(page.getByRole('region').first()).toBeVisible();
      // The coding agents come in after the page shows.
      await expect
        .element(page.getByText('Checking the coding agents…'))
        .not.toBeInTheDocument();
      shown.push(
        page
          .getByRole('heading', {level: 2})
          .elements()
          .map(h => h.textContent)
          .join(', '),
      );
      await screen.unmount();
    }

    expect(shown).toEqual([
      'Worktrees',
      'Theme, Text size, Code font, Code size, Code weight, Reduce motion',
      'tukod, Database, Claude Code, Antigravity',
    ]);
  });
});
