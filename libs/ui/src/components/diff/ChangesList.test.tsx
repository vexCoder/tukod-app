import {useState} from 'react';
import {render} from 'vitest-browser-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {
  ChangesList,
  type ChangesListItem,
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
    color: 'blue',
    working: false,
    files: [
      {path: 'src/google-client.ts', added: 1200, removed: 4},
      {path: 'package.json', added: 3, removed: 1},
    ],
  },
  {
    number: 3,
    title: 'Callback route',
    color: 'pink',
    working: true,
    files: [{path: 'src/google-client.ts', added: 8, removed: 0}],
  },
  {
    number: 5,
    title: 'Add sign-out to the menu',
    color: 'purple',
    working: false,
    files: [],
  },
];

/** The list, picking as the page does: what was picked is picked. */
function Picking({
  first = 'whole',
  onPick,
  onPickFile = () => {},
}: {
  first?: ChangesListPick;
  onPick?: (pick: ChangesListPick) => void;
  onPickFile?: (number: number, path: string) => void;
}) {
  const [picked, setPicked] = useState<ChangesListPick>(first);
  return (
    <ChangesList
      whole={{added: 1315, removed: 422}}
      items={ITEMS}
      picked={picked}
      onPick={pick => {
        setPicked(pick);
        onPick?.(pick);
      }}
      onPickFile={onPickFile}
    />
  );
}

const row = (name: string) => page.getByRole('button', {name, exact: true});
const current = () =>
  page
    .getByRole('button')
    .elements()
    .filter(b => b.getAttribute('aria-current') === 'true')
    .map(b => b.getAttribute('aria-label'));

describe('ChangesList', () => {
  it('lists all changes, then each work item with the files it changed under it', async () => {
    await render(<Picking />);

    expect(
      page
        .getByRole('button')
        .elements()
        .map(b => b.getAttribute('aria-label')),
    ).toEqual([
      'All changes',
      'W1 Google OAuth client',
      'src/google-client.ts in W1',
      'package.json in W1',
      'W3 Callback route',
      'src/google-client.ts in W3',
      'W5 Add sign-out to the menu',
    ]);
    await expect
      .element(row('All changes'))
      .toHaveTextContent('All changes+1,315−422');
    await expect
      .element(row('W5 Add sign-out to the menu'))
      .toHaveTextContent('W5Add sign-out to the menu—');
  });

  it('counts each work item’s own lines, and each of its files’, in one column', async () => {
    await render(<Picking />);

    await expect
      .element(row('W1 Google OAuth client'))
      .toHaveTextContent('W1Google OAuth client+1,203−5');
    await expect
      .element(row('src/google-client.ts in W1'))
      .toHaveTextContent('google-client.tssrc/+1,200−4');
    await expect
      .element(row('package.json in W1'))
      .toHaveTextContent('package.json+3−1');
    await expect
      .element(row('src/google-client.ts in W3'))
      .toHaveTextContent('google-client.tssrc/+8−0');
    // The one being done keeps its loader beside its count.
    await expect
      .element(row('W3 Callback route'))
      .toHaveTextContent('W3Callback route+8−0');
    const ends = page
      .getByRole('button')
      .elements()
      .flatMap(b => [...b.querySelectorAll('[data-plus-minus]')])
      .map(count => count.getBoundingClientRect().right);
    expect(ends).toHaveLength(6);
    expect(new Set(ends).size).toBe(1);
  });

  it('cuts a long title or folder off before its count, the whole one showing on hover', async () => {
    await render(
      <div style={{width: 280}}>
        <ChangesList
          whole={{added: 1, removed: 0}}
          items={[
            {
              number: 1,
              title: 'Callback route and state check for every provider',
              color: 'blue',
              working: false,
              files: [
                {
                  path: 'libs/infra-auth/src/providers/google/callback.ts',
                  added: 1,
                  removed: 0,
                },
              ],
            },
          ]}
          picked="whole"
          onPick={() => {}}
          onPickFile={() => {}}
        />
      </div>,
    );

    for (const [name, title] of [
      [
        'W1 Callback route and state check for every provider',
        'W1 Callback route and state check for every provider',
      ],
      [
        'libs/infra-auth/src/providers/google/callback.ts in W1',
        'libs/infra-auth/src/providers/google/callback.ts',
      ],
    ] as const) {
      const element = row(name).element();
      expect(element.getAttribute('title')).toBe(title);
      expect(element.scrollWidth).toBe(element.clientWidth);
      const cut = element.querySelector('.truncate')!;
      expect(cut.scrollWidth).toBeGreaterThan(cut.clientWidth);
    }
  });

  it('marks each work item with its colour, and the one being done with a turning amber loader', async () => {
    await render(<Picking />);

    const mark = row('W3 Callback route')
      .element()
      .querySelector('[data-color]')!;
    expect(mark.getAttribute('data-color')).toBe('pink');
    const loader = row('W3 Callback route').getByRole('img', {name: 'working'});
    expect(sameColor(styleOf(loader.element()).color, AMBER)).toBe(true);
    expect(styleOf(loader.element()).animationName).toBe('spin');
    expect(page.getByRole('img', {name: 'working'}).elements()).toHaveLength(1);
  });

  it('picks a row when it is pressed, its title brightening on the hover fill', async () => {
    const onPick = vi.fn<(pick: ChangesListPick) => void>();
    await render(<Picking onPick={onPick} />);

    await row('W3 Callback route').click();

    expect(onPick).toHaveBeenCalledExactlyOnceWith(3);
    expect(current()).toEqual(['W3 Callback route']);
    await userEvent.hover(row('All changes'));
    const picked = row('W3 Callback route').element();
    await expect
      .poll(() => sameColor(styleOf(picked).backgroundColor, HOVER))
      .toBe(true);
    const title = row('W3 Callback route').getByText('Callback route');
    expect(styleOf(title.element()).color).toBe(rgb(FG));
    const other = row('W1 Google OAuth client').getByText(
      'Google OAuth client',
    );
    expect(styleOf(other.element()).color).toBe(rgb(FG_SOFT));
  });

  it('picks a work item at one of its files', async () => {
    const onPickFile = vi.fn<(number: number, path: string) => void>();
    await render(<Picking onPickFile={onPickFile} />);

    await row('src/google-client.ts in W3').click();

    expect(onPickFile).toHaveBeenCalledExactlyOnceWith(
      3,
      'src/google-client.ts',
    );
  });

  it('moves through the work items with ↑ and ↓, the pick following at once, and stops at either end', async () => {
    const onPick = vi.fn<(pick: ChangesListPick) => void>();
    await render(<Picking onPick={onPick} />);

    await row('All changes').click();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(current()).toEqual(['W3 Callback route']);
    await expect.element(row('W3 Callback route')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Home}{End}');

    expect(current()).toEqual(['W5 Add sign-out to the menu']);
    expect(onPick.mock.calls.map(([pick]) => pick)).toEqual([
      'whole',
      1,
      3,
      5,
      5,
      3,
      'whole',
      5,
    ]);
  });
});
