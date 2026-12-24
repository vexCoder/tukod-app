import {useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../../test-layout';
import {ColumnMark} from '../marks/ColumnMark';
import {
  CommandPalette,
  type CommandPaletteProps,
  type PaletteSection,
} from './CommandPalette';

beforeEach(async () => {
  await page.viewport(1280, 800);
});

const SECTIONS: PaletteSection[] = [
  {
    id: 'tasks',
    title: 'Tasks',
    rows: [
      {
        id: 't12',
        mark: <ColumnMark color="amber" decorative />,
        number: 'TUK-12',
        text: 'Sign in with Google',
        where: 'In progress',
        kind: 'Task',
      },
      {
        id: 't9',
        mark: null,
        number: 'TUK-9',
        text: 'Accounts',
        passage: '…after they sign in…',
        where: 'Done',
        kind: 'Task',
      },
    ],
    more: 3,
  },
  {id: 'projects', title: 'Projects', rows: []},
  {
    id: 'actions',
    title: 'Actions',
    rows: [{id: 'new', mark: null, text: 'New task', typed: 'sign'}],
  },
];

function Palette(props: Partial<CommandPaletteProps>) {
  const [open, setOpen] = useState(true);
  const [words, setWords] = useState('sign');
  return (
    <CommandPalette
      open={open}
      onOpenChange={setOpen}
      words={words}
      onWordsChange={setWords}
      sections={SECTIONS}
      onPick={() => {}}
      onMore={() => {}}
      {...props}
    />
  );
}

const field = () => page.getByRole('combobox', {name: 'Search or do anything'});
const options = () =>
  page
    .getByRole('option')
    .elements()
    .map(o => o.getAttribute('aria-label'));
const lit = () =>
  page
    .getByRole('option')
    .elements()
    .filter(o => 'highlighted' in (o as HTMLElement).dataset)
    .map(o => o.getAttribute('aria-label'));

const FIRST = 'TUK-12, Sign in with Google, In progress, Task';
const SECOND = 'TUK-9, Accounts, …after they sign in…, Done, Task';
const MORE = '3 more in Tasks';
const NEW = 'New task “sign”';

describe('CommandPalette', () => {
  it('lists each section that has something, ready to type in, the first row lit', async () => {
    await render(<Palette />);

    await expect.element(field()).toHaveFocus();
    expect(options()).toEqual([FIRST, SECOND, MORE, NEW]);
    expect(
      page
        .getByRole('group')
        .elements()
        .map(g => g.firstElementChild?.textContent),
    ).toEqual(['Tasks', 'Actions']);
    await expect.poll(lit).toEqual([FIRST]);
  });

  it('marks what the words found, in the text and the passage', async () => {
    await render(<Palette />);

    await expect.element(field()).toBeVisible();
    expect(
      page
        .getByRole('mark')
        .elements()
        .map(m => m.textContent),
    ).toEqual(['Sign', 'sign']);
  });

  it('goes over the rows with the arrow keys, round the ends, and picks with Enter', async () => {
    const onPick = vi.fn<(id: string) => void>();
    const onMore = vi.fn<(id: string) => void>();
    await render(<Palette onPick={onPick} onMore={onMore} />);
    await expect.element(field()).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    await expect.poll(lit).toEqual([NEW]);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(onMore.mock.calls).toEqual([['tasks']]);
    await expect.element(field()).toBeVisible();
    await userEvent.keyboard('{ArrowUp}{Enter}');

    await expect.poll(() => onPick.mock.calls).toEqual([['t9']]);
    await expect.element(field()).not.toBeInTheDocument();
    expect(onMore).toHaveBeenCalledOnce();
  });

  it('lights the first row again as something else is typed', async () => {
    const onWordsChange = vi.fn<(words: string) => void>();
    await render(<Palette onWordsChange={onWordsChange} />);
    await expect.element(field()).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(lit).toEqual([SECOND]);

    await userEvent.keyboard('i');

    expect(onWordsChange.mock.calls).toEqual([['signi']]);
    await expect.poll(lit).toEqual([FIRST]);
  });

  it('picks a pressed row', async () => {
    const onPick = vi.fn<(id: string) => void>();
    await render(<Palette onPick={onPick} />);

    await page.getByRole('option', {name: NEW}).click();

    await expect.poll(() => onPick.mock.calls).toEqual([['new']]);
  });

  it('closes with Esc, whatever was typed', async () => {
    await render(<Palette />);
    await expect.element(field()).toHaveFocus();

    await userEvent.keyboard('{Escape}');

    await expect.element(field()).not.toBeInTheDocument();
  });

  it('stands 680 wide, 72 from the top, with its words in one column', async () => {
    await render(<Palette />);

    const dialog = page.getByRole('dialog', {name: 'Search or do anything'});
    await expect.element(dialog).toBeVisible();
    const {left, top, width} = box(dialog.element());
    expect({left, top, width}).toEqual({left: 300, top: 72, width: 680});
    const starts = page
      .getByRole('option')
      .elements()
      .filter(o => o.getAttribute('aria-label') !== MORE)
      .map(o => box(o.children[2]!).left - left);
    // The edge, 16 beside it, the mark's column and the number's.
    expect(starts).toEqual([93, 93, 93]);
  });
});
