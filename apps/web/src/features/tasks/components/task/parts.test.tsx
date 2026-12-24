import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ReadOnly} from '../../hooks/read-only';
import {AddAction, AddActions, InPlace, PlanSection, Refusal} from './parts';

/** Whether the element's wrapper shows: it is there at all times, but faded out. */
const shown = (element: Element) =>
  getComputedStyle(element.parentElement!).opacity === '1';

/** The lowest opacity the element is seen at over the next `ms`, frame by frame. */
function lowestOpacity(find: () => Element, ms = 400): Promise<number> {
  return new Promise(resolve => {
    let lowest = Number.POSITIVE_INFINITY;
    const end = performance.now() + ms;
    const look = () => {
      lowest = Math.min(lowest, Number(getComputedStyle(find()).opacity));
      if (performance.now() < end) requestAnimationFrame(look);
      else resolve(lowest);
    };
    look();
  });
}

describe('AddActions', () => {
  it('adds when clicked', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <PlanSection title="Goals">
        <AddActions always>
          <AddAction onClick={onClick}>Add goal</AddAction>
        </AddActions>
      </PlanSection>,
    );

    await page.getByRole('button', {name: 'Add goal'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });

  it.each(['cancelled', 'archived'] as const)(
    'has nothing to add with on a task that is %s',
    async closed => {
      await render(
        <ReadOnly value={closed}>
          <PlanSection title="Goals">
            <p>People sign in with Google</p>
            <AddActions always>
              <AddAction onClick={() => {}}>Add goal</AddAction>
            </AddActions>
          </PlanSection>
        </ReadOnly>,
      );

      await expect
        .element(page.getByText('People sign in with Google'))
        .toBeVisible();
      expect(page.getByRole('button').elements()).toEqual([]);
    },
  );

  /** A section with one goal, and the way to add another. */
  async function open(always?: boolean) {
    await render(
      <PlanSection title="Goals">
        <p style={{height: 28}}>People sign in with Google</p>
        <AddActions {...(always && {always})}>
          <AddAction onClick={() => {}}>Add goal</AddAction>
        </AddActions>
      </PlanSection>,
    );
    return page.getByRole('button', {name: 'Add goal'}).element();
  }
  const height = () =>
    page.getByRole('region', {name: 'Goals'}).element().getBoundingClientRect()
      .height;

  it('shows only while its section is hovered, taking no room', async () => {
    const add = await open();

    expect(shown(add)).toBe(false);
    expect(height()).toBe(28);
    await page.getByText('People sign in with Google').hover();
    await expect.poll(() => shown(add)).toBe(true);
    expect(height()).toBe(28);
  });

  it('shows while its section has the focus', async () => {
    const add = await open();

    (add as HTMLElement).focus();

    await expect.poll(() => shown(add)).toBe(true);
  });

  it('shows at all times when asked, as in an empty section', async () => {
    expect(shown(await open(true))).toBe(true);
    expect(height()).toBe(56);
  });
});

describe('Refusal', () => {
  it('says why, as an alert', async () => {
    await render(<Refusal>The task has no goal G2.</Refusal>);

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The task has no goal G2.');
  });
});

describe('InPlace', () => {
  it('shows at once on first show, with nothing fading in', async () => {
    await render(
      <InPlace state="reading">
        <p>People sign in with Google</p>
      </InPlace>,
    );

    const lowest = await lowestOpacity(
      () =>
        page.getByText('People sign in with Google').element().parentElement!,
    );
    expect(lowest).toBe(1);
  });

  it('fades the new one in when what it shows changes', async () => {
    const screen = await render(
      <InPlace state="reading">
        <p>People sign in with Google</p>
      </InPlace>,
    );

    await screen.rerender(
      <InPlace state="editing">
        <input aria-label="Goal" />
      </InPlace>,
    );

    const box = () =>
      page.getByRole('textbox', {name: 'Goal'}).element().parentElement!;
    expect(await lowestOpacity(box)).toBeLessThan(1);
    await expect.poll(() => getComputedStyle(box()).opacity).toBe('1');
  });

  it('keeps what it shows while its state stays, and starts it afresh when it changes', async () => {
    const at = (state: string) => (
      <InPlace state={state}>
        <input aria-label="Goal" />
      </InPlace>
    );
    const screen = await render(at('editing'));
    await page.getByRole('textbox', {name: 'Goal'}).fill('Every session ends');

    await screen.rerender(at('editing'));
    await expect
      .element(page.getByRole('textbox', {name: 'Goal'}))
      .toHaveValue('Every session ends');

    await screen.rerender(at('reading'));
    await expect
      .element(page.getByRole('textbox', {name: 'Goal'}))
      .toHaveValue('');
  });
});
