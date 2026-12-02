import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {SlideIn, SlideList} from '../lists/SlideList';
import {GoalItem, MilestoneItem, PlanWorkItem} from './PlanItems';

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

const AMBER = '#e4b64b';
const ORANGE = '#e5734f';
const INDIGO = '#6b76db';
const FG = '#e6e6e8';
const MUTED = '#8a8b91';
const FAINT = '#5a5b61';

const REVIEW = {name: 'Review', color: 'indigo'} as const;
const TODO = {name: 'Todo', color: 'gray'} as const;
const DONE = {name: 'Done', color: 'green'} as const;

/** Whether the element's wrapper shows: it is there at all times, but faded out. */
const shown = (element: Element) =>
  getComputedStyle(element.parentElement!).opacity === '1';

describe('GoalItem and MilestoneItem', () => {
  it('show a goal with its description, edited and removed from its row', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <GoalItem
        number={1}
        text="People sign in with Google"
        description="Through the Google consent screen"
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    await expect
      .element(page.getByText('Through the Google consent screen'))
      .toBeVisible();
    await page.getByText('People sign in with Google').hover();
    await page.getByRole('button', {name: 'Edit G1'}).click();
    await page.getByRole('button', {name: 'Remove G1'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('show a milestone with how many are done, and its work items', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <MilestoneItem
        number={1}
        title="Sign-in works"
        description="The OAuth client, its callback and the users table"
        done={{count: 1, of: 2}}
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          session="working"
          column={REVIEW}
          onOpen={onOpen}
        />
        <PlanWorkItem number={4} title="Callback route" column={TODO} />
      </MilestoneItem>,
    );
    const milestone = page.getByRole('region', {name: 'M1 Sign-in works'});

    await expect.element(milestone.getByText('1 of 2 done')).toBeVisible();
    await expect.element(milestone.getByText('working')).toBeVisible();
    await milestone.getByRole('button', {name: 'Auth settings screen'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe('MilestoneItem’s progress', () => {
  it('ticks its done count, and fills the line under its head to match, in green', async () => {
    function Finishing() {
      const [count, setCount] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setCount(3)}>
            Finish
          </button>
          <MilestoneItem
            number={1}
            title="Sign in works"
            done={{count, of: 4}}
          />
        </div>
      );
    }
    await render(<Finishing />);
    const line = () => document.querySelector<HTMLElement>('[data-done-line]')!;

    await expect.element(page.getByText('1 of 4 done')).toBeVisible();
    expect(line().style.scale).toBe('0.25 1');
    expect(styleOf(line()).backgroundColor).toBe(rgb('#4cb782'));
    await page.getByRole('button', {name: 'Finish'}).click();

    await expect.element(page.getByText('3 of 4 done')).toBeVisible();
    expect(line().style.scale).toBe('0.75 1');
  });
});

describe('PlanWorkItem', () => {
  it('shows its column as its colour mark and name', async () => {
    await render(
      <PlanWorkItem number={1} title="Auth settings screen" column={REVIEW} />,
    );

    const name = page.getByText('Review', {exact: true}).element();
    expect(styleOf(name).color).toBe(rgb(MUTED));
    const mark = document.querySelector('[data-color="indigo"]')!;
    expect(styleOf(mark).backgroundColor).toBe(rgb(INDIGO));
    expect(mark.getBoundingClientRect().width).toBe(8);
    expect(mark.getBoundingClientRect().right).toBeLessThan(
      name.getBoundingClientRect().left,
    );
  });

  it('shows what its agent is doing as a dot and its word, the dot breathing while it works', async () => {
    await render(
      <div>
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          session="working"
          column={REVIEW}
        />
        <PlanWorkItem
          number={2}
          title="Users table"
          session="waiting"
          column={TODO}
        />
        <PlanWorkItem
          number={3}
          title="Callback route"
          session="idle"
          column={TODO}
        />
      </div>,
    );

    const working = document.querySelector('[data-session="working"] > span')!;
    expect(styleOf(working).backgroundColor).toBe(rgb(AMBER));
    expect(styleOf(working).animationName).toBe('breathe');
    const waiting = document.querySelector('[data-session="waiting"] > span')!;
    expect(styleOf(waiting).backgroundColor).toBe(rgb(ORANGE));
    expect(styleOf(waiting).animationName).toBe('none');
    await expect.element(page.getByText('working')).toBeVisible();
    await expect.element(page.getByText('waiting')).toBeVisible();
    expect(document.querySelector('[data-session="idle"]')).toBeNull();
  });

  it('shows how many of its tests passed, as 1/2', async () => {
    await render(
      <PlanWorkItem
        number={2}
        title="Users table"
        tests={{passed: 1, total: 2}}
        column={TODO}
      />,
    );

    const tests = page.getByText('1/2', {exact: true});
    await expect.element(tests).toBeVisible();
    await expect.element(tests).toHaveAccessibleName('1 of 2 tests passed');
    expect(styleOf(tests.element()).fontFamily).toContain('Iosevka');
    expect(styleOf(tests.element()).color).toBe(rgb(FAINT));
  });

  it('mutes its title once its column counts as done', async () => {
    await render(
      <div>
        <PlanWorkItem number={0} title="Spike" column={DONE} done />
        <PlanWorkItem number={1} title="Users table" column={TODO} />
      </div>,
    );

    expect(
      styleOf(page.getByRole('button', {name: 'Spike'}).element()).color,
    ).toBe(rgb(MUTED));
    expect(
      styleOf(page.getByRole('button', {name: 'Users table'}).element()).color,
    ).toBe(rgb(FG));
  });

  it('edits and removes it from its row while hovered, with no approval of its own', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <PlanWorkItem
        number={3}
        title="Store tokens"
        column={TODO}
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );
    const edit = page.getByRole('button', {name: 'Edit W3'});

    expect(shown(edit.element())).toBe(false);
    await page.getByRole('button', {name: 'Store tokens'}).hover();
    await expect.poll(() => shown(edit.element())).toBe(true);
    await edit.click();
    await page.getByRole('button', {name: 'Remove W3'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
    expect(
      page
        .getByRole('button')
        .elements()
        .map(b => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Store tokens', 'Edit W3', 'Remove W3']);
  });

  it('has no actions when it can’t be changed from its row', async () => {
    await render(
      <PlanWorkItem number={3} title="Store tokens" column={TODO} />,
    );

    expect(
      page
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Store tokens']);
  });
});

describe('MilestoneItem, no milestone', () => {
  it('holds the work items in none, named No milestone, with no number, count or actions', async () => {
    await render(
      <MilestoneItem number={null}>
        <PlanWorkItem number={0} title="Spike" column={DONE} done />
      </MilestoneItem>,
    );
    const none = page.getByRole('region', {name: 'No milestone'});

    const head = none.getByRole('heading', {level: 3, name: 'No milestone'});
    await expect.element(head).toBeVisible();
    expect(styleOf(head.element()).color).toBe(rgb(MUTED));
    expect(styleOf(head.element()).fontWeight).toBe('600');
    expect(styleOf(head.element().querySelector('svg')!).color).toBe(
      rgb(FAINT),
    );
    await expect
      .element(none.getByRole('button', {name: 'Spike'}))
      .toBeVisible();
    expect(none.element().textContent).not.toContain(' done');
    expect(document.querySelector('[data-done-line]')).toBeNull();
    expect(none.getByRole('button').elements()).toHaveLength(1);
  });
});

describe('GoalItem in a SlideList', () => {
  it('shows at once on the list’s first show, and fades in when added after', async () => {
    function Goals({texts}: {texts: string[]}) {
      return (
        <SlideList>
          {texts.map((text, at) => (
            <SlideIn key={text}>
              <GoalItem number={at + 1} text={text} />
            </SlideIn>
          ))}
        </SlideList>
      );
    }
    const goal = (text: string) => () =>
      page.getByText(text).element().closest('.group')!;
    const screen = await render(<Goals texts={['People sign in']} />);

    expect(await lowestOpacity(goal('People sign in'))).toBe(1);
    await screen.rerender(<Goals texts={['People sign in', 'Tokens kept']} />);
    expect(await lowestOpacity(goal('Tokens kept'))).toBeLessThan(1);
  });
});
