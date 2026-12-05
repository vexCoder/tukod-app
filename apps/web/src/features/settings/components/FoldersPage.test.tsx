import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {FoldersPage} from './FoldersPage';

const DEFAULT = 'C:\\Users\\you\\AppData\\Roaming\\tukod\\worktrees';
const NOTE =
  'A change applies to new tasks. Existing tasks keep their folders.';

/** The Folders page, once `seed` has set up the backend. */
async function openPage(seed?: (backend: FakeBackend) => void) {
  const mounted = await renderComponent(backend => {
    seed?.(backend);
    return <FoldersPage />;
  });
  await expect.element(worktrees()).toBeVisible();
  return mounted;
}

const worktrees = () => page.getByRole('region', {name: 'Worktrees'});
const change = () => page.getByRole('button', {name: 'Change…'});
const reset = () => page.getByRole('button', {name: 'Reset to default'});
const alert = () => worktrees().getByRole('alert');
const roots = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'settings.setWorktreeRoot')
    .map(c => c.input);

describe('FoldersPage', () => {
  it('shows tukod’s own folder at the default, with nothing to reset', async () => {
    await openPage();

    await expect
      .element(worktrees())
      .toHaveTextContent(`Worktrees${DEFAULT}Change…${NOTE}`);
    await expect.element(reset()).not.toBeInTheDocument();
  });

  it('puts new tasks’ folders in the folder picked, then offers the default back', async () => {
    const {backend} = await openPage(b => b.picks.push('D:\\worktrees'));

    await change().click();

    await expect
      .element(worktrees())
      .toHaveTextContent(
        `WorktreesD:\\worktreesChange…Reset to defaultDefault: ${DEFAULT}${NOTE}`,
      );
    expect(roots(backend)).toEqual([{path: 'D:\\worktrees'}]);
    expect(backend.settings.worktreeRoot).toBe('D:\\worktrees');
  });

  it('changes nothing when the picker is cancelled', async () => {
    const {backend} = await openPage(b => b.picks.push(null));

    await change().click();

    await expect
      .poll(() => backend.calls.filter(c => c.path === 'dialogs.pickFolder'))
      .toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(roots(backend)).toEqual([]);
    await expect
      .element(worktrees())
      .toHaveTextContent(`Worktrees${DEFAULT}Change…${NOTE}`);
  });

  it('refuses a folder inside a project, saying so under the row', async () => {
    const {backend} = await openPage(b => {
      b.addProject({name: 'linkhq', path: 'W:\\work\\linkhq'});
      b.picks.push('W:\\work\\linkhq\\trees');
    });

    await change().click();

    await expect
      .element(alert())
      .toHaveTextContent('Pick a folder outside your projects.');
    await expect
      .element(worktrees())
      .toMatchTextContent(/^Worktrees.*worktreesChange…/);
    expect(backend.settings.worktreeRoot).toBeNull();
  });

  it('refuses a folder tukod can’t write to, until a pick that works', async () => {
    const {backend} = await openPage(b => {
      b.unwritable.add('C:\\Windows');
      b.picks.push('C:\\Windows', 'D:\\worktrees');
    });

    await change().click();
    await expect
      .element(alert())
      .toHaveTextContent("tukod can't write to that folder.");
    await change().click();

    await expect.element(alert()).not.toBeInTheDocument();
    await expect.element(worktrees()).toMatchTextContent(/D:\\worktrees/);
    expect(roots(backend)).toEqual([
      {path: 'C:\\Windows'},
      {path: 'D:\\worktrees'},
    ]);
  });

  it('puts them back in tukod’s own folder on Reset to default', async () => {
    const {backend} = await openPage(b => {
      b.settings.worktreeRoot = 'D:\\worktrees';
    });

    await reset().click();

    await expect
      .element(worktrees())
      .toHaveTextContent(`Worktrees${DEFAULT}Change…${NOTE}`);
    expect(roots(backend)).toEqual([{path: null}]);
    expect(backend.settings.worktreeRoot).toBeNull();
  });

  it('truncates a long folder in the middle, keeping its last part', async () => {
    await page.viewport(560, 600);
    await openPage(b => {
      b.settings.worktreeRoot =
        'D:\\a\\very\\long\\way\\down\\into\\the\\disk\\where\\tasks\\live\\worktrees';
    });

    const tail = worktrees().getByText('\\worktrees', {exact: true}).element();
    const head = tail.previousElementSibling!;
    expect(tail.scrollWidth).toBe(tail.clientWidth);
    expect(head.scrollWidth).toBeGreaterThan(head.clientWidth);
    expect(getComputedStyle(head).textOverflow).toBe('ellipsis');
  });
});
