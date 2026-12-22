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

  it('has Particle Rays behind it, in Moonbeam’s amount of dust', async () => {
    const dust = vi.spyOn(
      WebGL2RenderingContext.prototype,
      'drawArraysInstanced',
    );
    await openFirstLaunch();

    await expect.poll(() => dust.mock.lastCall?.[3]).toBe(6500);
    dust.mockRestore();
  });

  it('draws the rays in the theme’s colours, again when it changes', async () => {
    const colour = vi.spyOn(WebGL2RenderingContext.prototype, 'uniform3fv');
    /** What the dust, drawn last in a frame, is coloured. */
    const drawnIn = () =>
      Array.from((colour.mock.lastCall?.[1] ?? []) as number[], c =>
        Math.round(c * 255),
      );
    await openFirstLaunch();

    // Dark's text, #e6e6e8, as light.
    await expect.poll(drawnIn).toEqual([230, 230, 232]);
    document.documentElement.dataset['theme'] = 'wove';
    // Wove's dashed lines, #8f8a7e, as shade on its paper.
    await expect.poll(drawnIn).toEqual([143, 138, 126]);

    delete document.documentElement.dataset['theme'];
    colour.mockRestore();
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
