import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {AddAction, InPlace, PlanSection, Refusal} from './parts';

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

describe('PlanSection', () => {
  it('is a region named by its title, with what it holds faint beside it', async () => {
    await render(
      <PlanSection title="Questions" meta="1 open · 2 answered">
        <p>Where do tokens live?</p>
      </PlanSection>,
    );

    const section = page.getByRole('region', {name: 'Questions'});
    await expect
      .element(section.getByRole('heading', {level: 2, name: 'Questions'}))
      .toBeVisible();
    await expect
      .element(section.getByText('1 open · 2 answered'))
      .toBeVisible();
    await expect
      .element(section.getByText('Where do tokens live?'))
      .toBeVisible();
  });

  it('adds from the + at the end of its head', async () => {
    const onAdd = vi.fn<() => void>();
    await render(
      <PlanSection title="Goals" onAdd={onAdd}>
        {null}
      </PlanSection>,
    );

    await page.getByRole('button', {name: 'Add to Goals'}).click();

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('has no + when nothing can be added', async () => {
    await render(<PlanSection title="Goals">{null}</PlanSection>);

    await expect
      .element(page.getByRole('region', {name: 'Goals'}))
      .toBeVisible();
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});

describe('AddAction', () => {
  it('adds when clicked', async () => {
    const onClick = vi.fn<() => void>();
    await render(<AddAction onClick={onClick}>Add goal</AddAction>);

    await page.getByRole('button', {name: 'Add goal'}).click();

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows only while its section is hovered', async () => {
    await render(
      <PlanSection title="Goals">
        <p>People sign in with Google</p>
        <AddAction onClick={() => {}}>Add goal</AddAction>
      </PlanSection>,
    );
    const add = page.getByRole('button', {name: 'Add goal'}).element();

    expect(shown(add)).toBe(false);
    await page.getByText('People sign in with Google').hover();
    await expect.poll(() => shown(add)).toBe(true);
  });

  it('shows while its section has the focus', async () => {
    await render(
      <PlanSection title="Goals">
        <AddAction onClick={() => {}}>Add goal</AddAction>
      </PlanSection>,
    );
    const add = page.getByRole('button', {name: 'Add goal'});

    add.element().focus();

    await expect.poll(() => shown(add.element())).toBe(true);
  });

  it('shows at all times when asked, as in an empty section', async () => {
    await render(
      <PlanSection title="Goals">
        <AddAction always onClick={() => {}}>
          Add goal
        </AddAction>
      </PlanSection>,
    );

    expect(shown(page.getByRole('button', {name: 'Add goal'}).element())).toBe(
      true,
    );
  });

  it('shows with its milestone, not its whole section, when within one', async () => {
    await render(
      <PlanSection title="Milestones">
        <p>Sign-in works</p>
        <div className="group/milestone">
          <p>Users table</p>
          <AddAction within="milestone" onClick={() => {}}>
            Add work item
          </AddAction>
        </div>
      </PlanSection>,
    );
    const add = page.getByRole('button', {name: 'Add work item'}).element();

    await page.getByText('Sign-in works').hover();
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(shown(add)).toBe(false);
    await page.getByText('Users table').hover();
    await expect.poll(() => shown(add)).toBe(true);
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
