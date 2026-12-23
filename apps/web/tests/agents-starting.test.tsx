import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {cleanup} from 'vitest-browser-react';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// The coding agents start slowly, as on the first ask after tukod opens:
// nothing that only names them waits for them.

beforeEach(async () => {
  await page.viewport(1440, 900);
});

afterEach(async () => {
  await cleanup();
});

const dock = () => page.getByRole('complementary', {name: 'Chat'});
const bar = () => page.getByRole('banner');
const checking = () => page.getByText('Checking the coding agents…');

describe('while the coding agents start', () => {
  it('opens the chat at once, ready to type in, then names its agent', async () => {
    const {backend} = await renderApp('/', b => {
      withProject(b);
      b.holdAgents();
    });

    await page.getByRole('button', {name: 'Chat'}).click();

    await expect
      .element(dock().getByRole('textbox', {name: 'Message'}))
      .toBeVisible();
    backend.releaseAgents();
    await expect
      .element(dock().getByPlaceholder('Message Claude Code…'))
      .toBeVisible();
  });

  it('opens Settings at once, saying the agents are being checked, then lists them', async () => {
    const {backend} = await renderAppAfter(async b => {
      withProject(b);
      b.holdAgents();
      return '/settings';
    });

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Agents'}))
      .toBeVisible();
    await expect.element(checking()).toBeVisible();
    backend.releaseAgents();
    await expect.element(checking()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('list', {name: 'Coding agents'}))
      .toMatchTextContent(/Claude Code.*Antigravity/);
  });

  it('opens the workflows at once', async () => {
    await renderAppAfter(async b => {
      withProject(b);
      b.holdAgents();
      return '/workflows';
    });

    await expect
      .element(
        page.getByRole('region', {name: 'Canvas'}).getByRole('group', {
          name: 'Which column? the one it moved to: In progress, Done',
          exact: true,
        }),
      )
      .toBeVisible();
  });
});
