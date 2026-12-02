import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useState} from 'react';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {
  type ChangesListItem,
  ChangesList,
  type ChangesListPick,
} from './ChangesList';

const FG = '#e6e6e8';
const FG_SOFT = '#c6c7cc';
const AMBER = '#e4b64b';
const HOVER = '#ffffff0f';

const ITEMS: ChangesListItem[] = [
  {
    number: 1,
    title: 'Google OAuth client',
    working: false,
    column: {name: 'Done', color: 'green'},
    added: 1247,
    removed: 418,
    empty: false,
  },
  {
    number: 3,
    title: 'Callback route',
    working: true,
    column: {name: 'In progress', color: 'amber'},
    added: 62,
    removed: 4,
    empty: false,
  },
  {
    number: 5,
    title: 'Add sign-out to the menu',
    working: false,
    column: {name: 'To do', color: 'gray'},
    added: 0,
    removed: 0,
    empty: true,
  },
];

/** The list, picking as the page does: what was picked is picked. */
function Picking({
  loose = 0,
  first = 'whole',
  onPick,
}: {
  loose?: number;
  first?: ChangesListPick;
  onPick?: (pick: ChangesListPick) => void;
}) {
  const [picked, setPicked] = useState<ChangesListPick>(first);
  return (
    <ChangesList
      whole={{added: 1315, removed: 422}}
      items={ITEMS}
      loose={loose}
      picked={picked}
      onPick={pick => {
        setPicked(pick);
        onPick?.(pick);
      }}
    />
  );
}

const option = (name: string) => page.getByRole('option', {name});
const selected = () =>
  page
    .getByRole('option')
    .elements()
    .filter(o => o.getAttribute('aria-selected') === 'true')
    .map(o => o.getAttribute('aria-label'));

describe('ChangesList', () => {
  it('lists the whole task, then the work items as given, each with its lines added and removed', async () => {
    await render(<Picking />);

    expect(
      page
        .getByRole('option')
        .elements()
        .map(o => [o.getAttribute('aria-label'), o.textContent]),
    ).toEqual([
      ['Whole task', 'Whole task+1,315−422'],
      ['W1 Google OAuth client', 'W1Google OAuth client+1,247−418'],
      ['W3 Callback route', 'W3Callback route+62−4'],
      ['W5 Add sign-out to the menu', 'W5Add sign-out to the menu—'],
    ]);
  });

  it('marks a working work item with a turning amber loader, and each by its column’s colour', async () => {
    await render(<Picking />);

    const loader = option('W3 Callback route').getByRole('img', {
      name: 'working',
    });
    await expect.element(loader).toBeVisible();
    expect(sameColor(styleOf(loader.element()).color, AMBER)).toBe(true);
    expect(styleOf(loader.element()).animationName).toBe('spin');
    expect(
      option('W1 Google OAuth client')
        .getByRole('img', {name: 'working'})
        .elements(),
    ).toEqual([]);
    const mark = option('W3 Callback route')
      .element()
      .querySelector('[data-color]')!;
    expect(mark.getAttribute('data-color')).toBe('amber');
  });

  it('shows what no work item made only when there is some, with how many files', async () => {
    const screen = await render(<Picking />);
    expect(
      page.getByRole('option', {name: 'Not from a work item'}).elements(),
    ).toEqual([]);

    await screen.rerender(<Picking loose={2} />);

    await expect
      .element(option('Not from a work item'))
      .toHaveTextContent('Not from a work item2 files');
  });

  it('picks a row when it is pressed, its title brightening on the hover fill', async () => {
    const onPick = vi.fn<(pick: ChangesListPick) => void>();
    await render(<Picking onPick={onPick} />);

    await option('W3 Callback route').click();

    expect(onPick).toHaveBeenCalledExactlyOnceWith(3);
    expect(selected()).toEqual(['W3 Callback route']);
    await expect.element(option('W3 Callback route')).toHaveFocus();
    await userEvent.hover(page.getByRole('listbox'), {
      position: {x: 2, y: 2},
    });
    const picked = option('W3 Callback route').element();
    await expect
      .poll(() => sameColor(styleOf(picked).backgroundColor, HOVER))
      .toBe(true);
    const title = option('W3 Callback route').getByText('Callback route');
    expect(styleOf(title.element()).color).toBe(rgb(FG));
    const other = option('W1 Google OAuth client').getByText(
      'Google OAuth client',
    );
    expect(styleOf(other.element()).color).toBe(rgb(FG_SOFT));
  });

  it('moves through the rows with ↑ and ↓, the pick following at once, and stops at either end', async () => {
    const onPick = vi.fn<(pick: ChangesListPick) => void>();
    await render(<Picking loose={2} onPick={onPick} />);

    await option('Whole task').click();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(selected()).toEqual(['W3 Callback route']);
    await expect.element(option('W3 Callback route')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(selected()).toEqual(['Not from a work item']);
    await userEvent.keyboard('{ArrowUp}');
    expect(selected()).toEqual(['W5 Add sign-out to the menu']);
    await userEvent.keyboard('{Home}');
    expect(selected()).toEqual(['Whole task']);
    await userEvent.keyboard('{ArrowUp}{End}');

    expect(selected()).toEqual(['Not from a work item']);
    expect(onPick.mock.calls.map(([pick]) => pick)).toEqual([
      'whole',
      1,
      3,
      5,
      'loose',
      'loose',
      5,
      'whole',
      'whole',
      'loose',
    ]);
  });

  it('is reached by Tab at the picked row', async () => {
    await render(
      <>
        <button type="button">Before</button>
        <Picking first={3} />
      </>,
    );

    await page.getByRole('button', {name: 'Before'}).click();
    await userEvent.tab();

    await expect.element(option('W3 Callback route')).toHaveFocus();
  });
});
