import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import type {SettingsPage} from '../utils/pages';
import {SettingsSidebar} from './SettingsSidebar';

/** Settings' sidebar with `open` open, once `seed` has set up the backend. */
async function openSidebar(
  open: SettingsPage,
  seed?: (backend: FakeBackend) => void,
) {
  const mounted = await renderComponent(backend => {
    seed?.(backend);
    return {
      ui: <SettingsSidebar page={open} />,
      route: '/settings',
      path: open === 'agents' ? '/settings' : `/settings?page=${open}`,
    };
  });
  await expect.element(nav()).toBeVisible();
  return mounted;
}

const nav = () => page.getByRole('navigation', {name: 'Settings pages'});
const link = (name: string | RegExp) => nav().getByRole('link', {name});

describe('SettingsSidebar', () => {
  it('lists its pages under Coding and App, counting the coding agents', async () => {
    await openSidebar('agents');

    await expect
      .element(nav())
      .toHaveTextContent('SettingsCodingAgents2FoldersAppAppearanceAbout');
    expect(
      nav()
        .getByRole('heading', {level: 2})
        .elements()
        .map(h => h.textContent),
    ).toEqual(['Coding', 'App']);
    await expect
      .element(nav().getByRole('img', {name: "An agent isn't signed in"}))
      .not.toBeInTheDocument();
  });

  it('marks the page open', async () => {
    await openSidebar('appearance');

    expect(
      nav()
        .getByRole('link')
        .elements()
        .filter(l => l.getAttribute('aria-current') === 'page')
        .map(l => l.textContent),
    ).toEqual(['Appearance']);
  });

  it('opens each page by its link, Agents with none', async () => {
    const {history} = await openSidebar('agents');

    await link('Folders').click();
    await expect.poll(() => history.location.search).toBe('?page=folders');
    await link('About').click();
    await expect.poll(() => history.location.search).toBe('?page=about');
    await link(/^Agents/).click();

    await expect.poll(() => history.location.search).toBe('');
    expect(history.location.pathname).toBe('/settings');
  });

  it('marks Agents in orange while an agent isn’t signed in', async () => {
    await openSidebar('folders', b => b.signOut('antigravity'));

    await expect
      .element(
        link(/^Agents/).getByRole('img', {name: "An agent isn't signed in"}),
      )
      .toBeVisible();
    expect(
      getComputedStyle(
        link(/^Agents/)
          .getByRole('img')
          .element(),
      ).backgroundColor,
    ).toBe('rgb(229, 115, 79)');
  });
});
