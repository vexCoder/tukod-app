import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../../test-layout';
import {rgb, styleOf} from '../../test-utils';
import {ImpactMark, LeftOut, ScopeItem, type ScopePlace} from './ScopeItem';

const USERS: ScopePlace = {
  number: 2,
  scope: 'link-hq-be',
  module: 'users/user.entity.ts',
  changes: 'Adds a Google ID',
  impact: 'high',
  notes: 'Every sign-in reads this table',
};
const BUTTON: ScopePlace = {
  number: 11,
  scope: 'web',
  module: 'sign-in/',
  changes: 'Adds the button',
  impact: 'low',
  notes: '',
};

/** The places in a page 600 wide, each a link to `#` and its module. */
function Scope({
  places,
  onRemove,
}: {
  places: ScopePlace[];
  onRemove?: (module: string) => void;
}) {
  return (
    <div data-testid="page" style={{width: 600}}>
      <div>
        {places.map(place => (
          <ScopeItem
            key={place.module}
            place={place}
            render={<a href={`#${place.module}`} />}
            {...(onRemove && {onRemove: () => onRemove(place.module)})}
          />
        ))}
        <LeftOut>
          <p>Other sign-ins</p>
        </LeftOut>
      </div>
    </div>
  );
}

const line = (module: string) => page.getByRole('link', {name: module});
const left = (words: string) =>
  box(page.getByText(words, {exact: true}).first().element()).left -
  box(page.getByTestId('page').element()).left;

describe('ScopeItem', () => {
  it('says how much could break, its number, where it is and what changes, and leaves its notes to its page', async () => {
    await render(<Scope places={[USERS]} />);

    await expect
      .element(line('users/user.entity.ts'))
      .toHaveAttribute('href', '#users/user.entity.ts');
    await expect
      .element(page.getByRole('img', {name: 'High impact'}))
      .toHaveAttribute('title', 'High impact');
    await expect.element(page.getByText('S2')).toBeVisible();
    await expect
      .element(page.getByText('link-hq-be · Adds a Google ID'))
      .toBeVisible();
    expect(page.getByText(USERS.notes).elements()).toEqual([]);
  });

  it('opens its page wherever it is clicked, and is removed with its ×', async () => {
    const onRemove = vi.fn<(module: string) => void>();
    await render(<Scope places={[USERS]} onRemove={onRemove} />);

    await page.getByText(/Adds a Google ID/).click({force: true});
    expect(location.hash).toBe('#users/user.entity.ts');

    location.hash = '';
    await page.getByRole('button', {name: 'Remove S2'}).click();
    expect(onRemove.mock.calls).toEqual([['users/user.entity.ts']]);
    expect(location.hash).toBe('');
  });

  it('shows two lines of what changes, and keeps a long path inside the page', async () => {
    await render(
      <Scope
        places={[
          {
            ...USERS,
            module: 'src/features/'.repeat(12),
            changes: 'It takes the uuid of a replacement. '.repeat(20),
          },
        ]}
      />,
    );

    const changes = page.getByText(/It takes the uuid/).element();
    // Two lines of 12 at 1.4.
    expect(Math.round(box(changes).height)).toBe(34);
    const around = page.getByTestId('page').element();
    expect(around.scrollWidth).toBe(600);
  });

  it('starts every place’s words, and what is left out, in one column', async () => {
    await render(<Scope places={[USERS, BUTTON]} />);

    expect(
      ['users/user.entity.ts', 'sign-in/', 'Other sign-ins'].map(left),
    ).toEqual([88, 88, 88]);
    expect([left('S2'), left('S11')]).toEqual([24, 24]);
  });
});

describe('ImpactMark', () => {
  it('lights one bar, two or three, high in amber', async () => {
    await render(
      <div>
        <ImpactMark impact="low" />
        <ImpactMark impact="medium" />
        <ImpactMark impact="high" />
      </div>,
    );
    const mark = (name: string) => page.getByRole('img', {name}).element();
    const lit = (name: string) =>
      [...mark(name).children].filter(
        bar => styleOf(bar).backgroundColor === styleOf(mark(name)).color,
      ).length;

    expect(['Low impact', 'Medium impact', 'High impact'].map(lit)).toEqual([
      1, 2, 3,
    ]);
    expect(styleOf(mark('High impact')).color).toBe(rgb('#e4b64b'));
  });
});
