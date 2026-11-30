import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useDialogs} from '@/stores/dialogs';
import {renderComponent} from '@/testing/render-component';
import {FirstLaunch} from './FirstLaunch';

/** The first launch, with Add project counted; `dialogOpen` if the dialog is open already. */
async function openFirstLaunch({dialogOpen = false} = {}) {
  const openAddProject = vi.fn<() => void>();
  useDialogs.setState({openAddProject, addProject: dialogOpen});
  const mounted = await renderComponent(() => (
    <>
      <FirstLaunch />
      <input aria-label="Elsewhere" />
    </>
  ));
  await expect
    .element(page.getByRole('heading', {name: 'Add your first project'}))
    .toBeVisible();
  return {...mounted, openAddProject};
}

/** Enter, pressed with nothing focused. */
async function pressEnterOnThePage() {
  (document.activeElement as HTMLElement | null)?.blur();
  expect(document.activeElement).toBe(document.body);
  await userEvent.keyboard('{Enter}');
}

describe('FirstLaunch', () => {
  it('asks for the first project, and says how', async () => {
    await openFirstLaunch();

    await expect
      .element(
        page.getByText(
          'Point tukod at a git repo. Its tasks are planned with Claude Code, then worked across a board, each in its own worktree.',
        ),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'Or pick a folder that isn’t a repo yet, and tukod makes one.',
        ),
      )
      .toBeVisible();
  });

  it('opens Add project from its button', async () => {
    const {openAddProject} = await openFirstLaunch();

    await page.getByRole('button', {name: 'Add project'}).click();

    expect(openAddProject).toHaveBeenCalledTimes(1);
  });

  it('opens Add project on Enter', async () => {
    const {openAddProject} = await openFirstLaunch();

    await pressEnterOnThePage();

    expect(openAddProject).toHaveBeenCalledTimes(1);
  });

  it('leaves Enter alone while you type somewhere', async () => {
    const {openAddProject} = await openFirstLaunch();

    await page.getByRole('textbox', {name: 'Elsewhere'}).click();
    await userEvent.keyboard('{Enter}');

    expect(openAddProject).not.toHaveBeenCalled();
  });

  it('leaves Enter alone while the dialog is open', async () => {
    const {openAddProject} = await openFirstLaunch({dialogOpen: true});

    await pressEnterOnThePage();

    expect(openAddProject).not.toHaveBeenCalled();
  });

  it('opens nothing on another key', async () => {
    const {openAddProject} = await openFirstLaunch();

    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard('{Space}');

    expect(openAddProject).not.toHaveBeenCalled();
  });

  it('stops listening once it is gone', async () => {
    const {openAddProject, screen} = await openFirstLaunch();

    await screen.unmount();
    await pressEnterOnThePage();

    expect(openAddProject).not.toHaveBeenCalled();
  });
});
