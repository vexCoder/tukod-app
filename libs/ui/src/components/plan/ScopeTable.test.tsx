import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  ImpactMark,
  ScopeFields,
  type ScopePlace,
  ScopeTable,
} from './ScopeTable';

const USERS: ScopePlace = {
  scope: 'hq-be',
  module: 'users/user.entity.ts',
  changes: 'Adds a Google ID',
  impact: 'high',
  notes: 'Every sign-in reads this table',
};
const BUTTON: ScopePlace = {
  scope: 'hq-fe',
  module: 'sign-in/',
  changes: 'Adds the button',
  impact: 'low',
  notes: '',
};

/** The table row by row, each cell's words. */
const rows = () =>
  page
    .getByRole('row')
    .elements()
    .map(row => [...row.children].map(cell => cell.textContent));

describe('ScopeTable', () => {
  it('shows each place with its impact and notes, and what is left out under them', async () => {
    await render(
      <ScopeTable places={[USERS, BUTTON]} leftOut="Other sign-ins" />,
    );

    await expect.element(page.getByRole('table')).toBeVisible();
    expect(rows()).toEqual([
      ['Scope', 'Module', 'Changes', 'Impact', 'Notes'],
      [
        'hq-be',
        'users/user.entity.ts',
        'Adds a Google ID',
        'High',
        'Every sign-in reads this table',
      ],
      ['hq-fe', 'sign-in/', 'Adds the button', 'Low', ''],
    ]);
    await expect.element(page.getByText('Left out')).toBeVisible();
    await expect.element(page.getByText('Other sign-ins')).toBeVisible();
  });

  it('has no table with no places, and no Left out with nothing left out', async () => {
    const screen = await render(<ScopeTable places={[]} leftOut="Refunds" />);
    await expect.element(page.getByText('Refunds')).toBeVisible();
    expect(page.getByRole('table').elements()).toEqual([]);

    await screen.rerender(<ScopeTable places={[BUTTON]} />);
    expect(page.getByText('Left out').elements()).toEqual([]);
  });

  it('keeps a long path inside its column', async () => {
    await render(
      <div style={{width: 600}}>
        <ScopeTable places={[{...USERS, module: 'src/features/'.repeat(8)}]} />
      </div>,
    );

    const cells = page.getByRole('cell').elements();
    for (const cell of cells) {
      expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
    }
  });
});

describe('ImpactMark', () => {
  it('lights one bar, two or three, and says which, high in amber', async () => {
    await render(
      <div>
        <ImpactMark impact="low" />
        <ImpactMark impact="medium" />
        <ImpactMark impact="high" />
      </div>,
    );
    const lit = (word: string) => {
      const mark = page.getByText(word).element();
      const {color} = styleOf(mark);
      return [...mark.querySelectorAll('[aria-hidden] > span')].filter(
        bar => styleOf(bar).backgroundColor === color,
      ).length;
    };

    expect([lit('Low'), lit('Medium'), lit('High')]).toEqual([1, 2, 3]);
    expect(styleOf(page.getByText('High').element()).color).toBe(
      rgb('#e4b64b'),
    );
  });
});

describe('ScopeFields', () => {
  /** The fields over these places, and what they are now. */
  async function open(from: ScopePlace[]) {
    let now = from;
    function Fields() {
      const [places, setPlaces] = useState(from);
      now = places;
      return <ScopeFields places={places} onPlacesChange={setPlaces} />;
    }
    await render(<Fields />);
    return () => now;
  }

  it('changes what a place says, and its impact', async () => {
    const now = await open([USERS, BUTTON]);

    await page.getByLabelText('Place 2, module').fill('button.tsx');
    await page.getByLabelText('Place 2, notes').fill('Shared');
    await page.getByRole('combobox', {name: 'Place 2, impact'}).click();
    await page.getByRole('option', {name: 'Medium'}).click();

    await expect
      .poll(now)
      .toEqual([
        USERS,
        {...BUTTON, module: 'button.tsx', notes: 'Shared', impact: 'medium'},
      ]);
  });

  it('adds a place in the same app as the last, and removes the one asked', async () => {
    const now = await open([USERS, BUTTON]);

    await page.getByRole('button', {name: 'Add place'}).click();
    await page.getByRole('button', {name: 'Remove place 1'}).click();

    await expect
      .poll(now)
      .toEqual([
        BUTTON,
        {scope: 'hq-fe', module: '', changes: '', impact: 'low', notes: ''},
      ]);
  });
});
