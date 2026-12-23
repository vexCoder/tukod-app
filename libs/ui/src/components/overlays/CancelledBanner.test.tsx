import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  ArchivedBanner,
  CancelledBanner,
  CleaningBanner,
} from './CancelledBanner';

// The design's values (design/tukod.figcraft, Components — Task actions).
const BAND = '#0a0a0b';
const LINE = '#141517';
const FAINT = '#5a5b61';
const FG_SOFT = '#c6c7cc';
// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

const banner = () => page.getByRole('region', {name: 'Cancelled'});

describe('CancelledBanner', () => {
  it('says when it was cancelled and what was kept, then Restore and Delete task…', async () => {
    await render(
      <CancelledBanner ago="3 days" onRestore={() => {}} onDelete={() => {}} />,
    );

    await expect
      .element(banner())
      .toHaveTextContent(
        'Cancelled 3 days ago.Its agents are stopped; its worktree and branch are kept.RestoreDelete task…',
      );
  });

  it('is 36 high on the band over a faint line, padded 20 at its sides', async () => {
    await render(
      <div style={{width: 900}}>
        <CancelledBanner
          ago="3 days"
          onRestore={() => {}}
          onDelete={() => {}}
        />
      </div>,
    );

    const look = styleOf(banner().element());
    expect(banner().element().getBoundingClientRect().height).toBe(36);
    expect(look.backgroundColor).toBe(rgb(BAND));
    expect(look.borderBottomColor).toBe(rgb(LINE));
    expect(look.borderBottomWidth).toBe('1px');
    expect(look.paddingLeft).toBe('20px');
    expect(look.paddingRight).toBe('20px');
  });

  it('says when in body text, what was kept faint, Restore in the accent and Delete task… faint', async () => {
    await render(
      <CancelledBanner ago="3 days" onRestore={() => {}} onDelete={() => {}} />,
    );

    expect(
      styleOf(page.getByText('Cancelled 3 days ago.').element()).color,
    ).toBe(rgb(FG_SOFT));
    expect(
      styleOf(
        page
          .getByText(
            'Its agents are stopped; its worktree and branch are kept.',
          )
          .element(),
      ).color,
    ).toBe(rgb(FAINT));
    const restore = page.getByRole('button', {name: 'Restore'}).element();
    expect(styleOf(restore).color).toBe(rgb(ACCENT));
    expect(styleOf(restore).fontWeight).toBe('600');
    expect(restore.querySelector('svg')!.getAttribute('width')).toBe('12');
    const goes = page.getByRole('button', {name: 'Delete task…'}).element();
    expect(styleOf(goes).color).toBe(rgb(FAINT));
    expect(styleOf(goes).fontWeight).toBe('400');
  });

  it('takes the sides of the page under it', async () => {
    await render(
      <CancelledBanner
        ago="3 days"
        onRestore={() => {}}
        onDelete={() => {}}
        className="px-48"
      />,
    );

    expect(styleOf(banner().element()).paddingLeft).toBe('48px');
  });

  it('restores, or asks to delete', async () => {
    const onRestore = vi.fn<() => void>();
    const onDelete = vi.fn<() => void>();
    await render(
      <CancelledBanner
        ago="3 days"
        onRestore={onRestore}
        onDelete={onDelete}
      />,
    );

    await page.getByRole('button', {name: 'Restore'}).click();
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    await page.getByRole('button', {name: 'Delete task…'}).click();

    expect(onDelete).toHaveBeenCalledOnce();
  });
});

describe('ArchivedBanner', () => {
  it('says when it was archived, that it can only be read, and asks to delete it', async () => {
    const onDelete = vi.fn<() => void>();
    await render(<ArchivedBanner ago="3 days" onDelete={onDelete} />);

    const archived = page.getByRole('region', {name: 'Archived'});
    await expect
      .element(archived)
      .toHaveTextContent(
        'Archived 3 days ago.You can read it, not change it.Delete task…',
      );
    expect(archived.element().getBoundingClientRect().height).toBe(36);
    await page.getByRole('button', {name: 'Delete task…'}).click();

    expect(onDelete).toHaveBeenCalledOnce();
  });
});

describe('CleaningBanner', () => {
  it('says what is being done, with nothing to press', async () => {
    await render(<CleaningBanner doing="Archiving" />);

    const cleaning = page.getByRole('region', {name: 'Archiving'});
    await expect
      .element(cleaning)
      .toHaveTextContent(
        'Archiving…Its agents stop first, then its folder goes.',
      );
    expect(cleaning.getByRole('button').elements()).toEqual([]);
  });
});
