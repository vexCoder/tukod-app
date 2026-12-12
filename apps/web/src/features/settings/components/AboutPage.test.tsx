import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {AboutPage} from './AboutPage';

const DATABASE = 'C:\\Users\\you\\AppData\\Roaming\\tukod\\tukod.db';

/** The About page, once `seed` has set up the backend. */
async function openPage(seed?: (backend: FakeBackend) => void) {
  const mounted = await renderComponent(backend => {
    seed?.(backend);
    return <AboutPage />;
  });
  await expect.element(row('tukod')).toBeVisible();
  return mounted;
}

afterEach(() => {
  vi.restoreAllMocks();
});

const row = (name: string) => page.getByRole('region', {name, exact: true});

describe('AboutPage', () => {
  it('shows tukod’s version, its database, and each coding agent’s version', async () => {
    await openPage();

    // The coding agents come in after the page shows.
    await expect
      .poll(() =>
        page
          .getByRole('region')
          .elements()
          .map(r => r.textContent),
      )
      .toEqual([
        'tukod0.1.0',
        `Database${DATABASE}Show in folder`,
        'CCClaude Codeclaude-agent-acp 0.113.0',
        'AGAntigravityAntigravity ACP Server 1.5.22',
      ]);
  });

  it('says a coding agent isn’t installed', async () => {
    await openPage(b => {
      Object.assign(b.codingAgents[1]!, {
        status: 'missing',
        problem: 'spawn agy ENOENT',
        options: null,
        readAt: null,
        version: null,
      });
    });

    await expect
      .element(row('Antigravity'))
      .toHaveTextContent('AGAntigravitynot installed');
  });

  it('shows the database in its folder', async () => {
    const {backend} = await openPage();

    await page.getByRole('button', {name: 'Show in folder'}).click();

    await expect.poll(() => backend.shownInFolder).toEqual([DATABASE]);
  });

  it('copies all four lines as plain text', async () => {
    const copy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await openPage();

    await page.getByRole('button', {name: 'Copy all'}).click();

    expect(copy.mock.calls).toEqual([
      [
        [
          'tukod 0.1.0',
          `Database ${DATABASE}`,
          'Claude Code claude-agent-acp 0.113.0',
          'Antigravity Antigravity ACP Server 1.5.22',
        ].join('\n'),
      ],
    ]);
  });
});
