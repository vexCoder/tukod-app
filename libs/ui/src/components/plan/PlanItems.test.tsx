import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {SlideIn, SlideList} from '../lists/SlideList';
import {TestCaseRow, WorkItemTag} from '../work-item/TestCaseRow';
import {GoalItem, MilestoneItem, PlanWorkItem, SideWorkItem} from './PlanItems';
import {AnsweredQuestion, OpenQuestion, WaitingQuestion} from './Question';
import {LeftOut, ScopeItem, ScopeList} from './ScopeItem';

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
const GREEN = '#4cb782';
const FG = '#e6e6e8';
const MUTED = '#8a8b91';
const FAINT = '#5a5b61';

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

  it('show a milestone with its work items', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <MilestoneItem
        number={1}
        title="Sign-in works"
        description="The OAuth client, its callback and the users table"
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          status="active"
          onOpen={onOpen}
        />
        <PlanWorkItem number={4} title="Callback route" status="todo" />
      </MilestoneItem>,
    );
    const milestone = page.getByRole('region', {name: 'M1 Sign-in works'});

    await expect
      .element(milestone.getByRole('heading', {name: 'Sign-in works'}))
      .toBeVisible();
    await expect
      .element(milestone.getByRole('img', {name: 'Being done'}))
      .toBeVisible();
    await milestone.getByRole('button', {name: 'Auth settings screen'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe('PlanWorkItem', () => {
  it('shows where it is, turning amber while it is being done and green once done', async () => {
    await render(
      <div>
        <PlanWorkItem number={1} title="Settings screen" status="done" />
        <PlanWorkItem number={2} title="Users table" status="active" />
        <PlanWorkItem number={3} title="Callback route" status="todo" />
      </div>,
    );

    const mark = (name: string) =>
      page.getByRole('img', {name, exact: true}).element();
    expect(styleOf(mark('Done')).color).toBe(rgb(GREEN));
    expect(styleOf(mark('Being done')).color).toBe(rgb(AMBER));
    expect(styleOf(mark('To do')).color).toBe(rgb(FAINT));
  });

  it('says in orange when it needs you, or you asked for changes to it', async () => {
    await render(
      <div>
        <PlanWorkItem number={1} title="Settings screen" status="todo" />
        <PlanWorkItem number={2} title="Users table" status="active" waiting />
        <PlanWorkItem number={3} title="Callback" status="todo" changes />
      </div>,
    );

    const needs = page.getByText('Needs you');
    await expect.element(needs).toBeVisible();
    expect(styleOf(needs.element()).color).toBe(rgb(ORANGE));
    await expect.element(page.getByText('Changes asked for')).toBeVisible();
    expect(needs.elements()).toHaveLength(1);
  });

  it('shows how many of its tests passed, as 1 of 2 tests', async () => {
    await render(
      <PlanWorkItem
        number={2}
        title="Users table"
        tests={{passed: 1, total: 2}}
        status="todo"
      />,
    );

    const tests = page.getByText('1 of 2 tests', {exact: true});
    await expect.element(tests).toBeVisible();
    await expect.element(tests).toHaveAccessibleName('1 of 2 tests passed');
    expect(styleOf(tests.element()).fontFamily).toContain('Iosevka');
    expect(styleOf(tests.element()).color).toBe(rgb(FAINT));
  });

  it('says so when it has no tests', async () => {
    await render(
      <PlanWorkItem
        number={2}
        title="Users table"
        tests={{passed: 0, total: 0}}
        status="todo"
      />,
    );

    await expect
      .element(page.getByText('no tests', {exact: true}))
      .toBeVisible();
  });

  it('mutes its title once it is done', async () => {
    await render(
      <div>
        <PlanWorkItem number={0} title="Spike" status="done" />
        <PlanWorkItem number={1} title="Users table" status="todo" />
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
        status="todo"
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
      <PlanWorkItem number={3} title="Store tokens" status="todo" />,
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
  it('only holds the work items in none, with no head', async () => {
    await render(
      <MilestoneItem number={null}>
        <PlanWorkItem number={0} title="Spike" status="done" />
      </MilestoneItem>,
    );
    const none = page.getByRole('region', {name: 'No milestone'});

    await expect
      .element(none.getByRole('button', {name: 'Spike'}))
      .toBeVisible();
    expect(none.element().textContent).toBe('W0Spike');
    expect(none.getByRole('heading').elements()).toEqual([]);
  });
});

describe('the plan’s lines', () => {
  it('start their words in one column, and end at one edge', async () => {
    await render(
      <div style={{width: 700}}>
        <GoalItem number={1} text="A goal" description="What it means" />
        <MilestoneItem number={1} title="A milestone" description="It covers" />
        <PlanWorkItem
          number={12}
          title="A work item"
          status="done"
          tests={{passed: 0, total: 0}}
          onEdit={() => {}}
        />
        <TestCaseRow
          number={1}
          text="A test"
          status="passed"
          opens
          tag={<WorkItemTag number={1} render={<a href="#w1" />} />}
        />
        <WaitingQuestion number={2} text="A question" onAnswer={() => {}} />
        <AnsweredQuestion
          number={1}
          text="An answered one"
          answer="Yes"
          words="For now"
          onChange={() => {}}
        />
        <OpenQuestion
          number={3}
          text="An open one"
          options={[]}
          onAnswer={() => {}}
          inPlan
        />
        <ScopeList places={[{scope: 'api'}]}>
          <ScopeItem
            place={{
              scope: 'api',
              module: 'auth/',
              changes: 'Sessions',
              impact: 'low',
              notes: '',
            }}
            render={<a href="#place" />}
          />
          <LeftOut>
            <p>Not this</p>
          </LeftOut>
        </ScopeList>
      </div>,
    );
    const box = (words: string) =>
      page.getByText(words, {exact: true}).element().getBoundingClientRect();
    const left = page.getByText('G1').element().closest('.group')!;
    const from = left.getBoundingClientRect().left;

    for (const words of [
      'A goal',
      'A milestone',
      'A work item',
      'A test',
      'A question',
      'An answered one',
      'An open one',
      'auth/',
      'Not this',
    ]) {
      expect([words, box(words).left - from]).toEqual([words, 88]);
    }
    for (const words of ['G1', 'M1', 'W12', 'T1', 'Q2', 'Q1', 'Q3', 'api']) {
      expect([words, box(words).left - from]).toEqual([words, 24]);
    }
    for (const words of ['no tests', 'Answer', 'Change']) {
      expect([words, Math.round(box(words).right - from)]).toEqual([
        words,
        700,
      ]);
    }
    expect(
      page
        .getByRole('link', {name: 'W1', exact: true})
        .element()
        .getBoundingClientRect().right - from,
    ).toBe(700);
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

describe('SideWorkItem', () => {
  it('is one line that opens it, its title cut to fit with the whole one in its tooltip', async () => {
    const title = 'Callback route and state check, with a long name';
    await render(
      <div style={{width: 200}}>
        <SideWorkItem
          number={2}
          title={title}
          status="active"
          render={<a href="#w2" />}
        />
      </div>,
    );

    const line = page.getByRole('link', {name: /W2/});
    await expect.element(line).toHaveAttribute('href', '#w2');
    await expect.element(line).toHaveAttribute('title', title);
    await expect
      .element(line.getByRole('img', {name: 'Being done'}))
      .toBeVisible();
    const text = page.getByText(title).element();
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(line.element().getBoundingClientRect().width).toBeLessThanOrEqual(
      200,
    );
  });

  it('is faint once done', async () => {
    await render(
      <SideWorkItem
        number={1}
        title="Google OAuth client"
        status="done"
        render={<a href="#w1" />}
      />,
    );

    expect(styleOf(page.getByText('Google OAuth client').element()).color).toBe(
      styleOf(page.getByText('W1').element()).color,
    );
  });
});
