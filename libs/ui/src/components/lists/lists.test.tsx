import {CircleX, ListChecks, Tag, TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {EventLine} from './EventLine';
import {ListEditor} from './ListEditor';
import {ListGroup} from './ListGroup';
import {ListRow, RowMeta} from './ListRow';

const FAILED = '#e5534b';
const NEEDS_YOU = '#e5734f';
const FAINT = '#5a5b61';
const DONE = '#4cb782';
const HOVER = '#ffffff0f';

describe('ListGroup', () => {
  it('opens and closes its rows from its band', async () => {
    await render(
      <ListGroup title="In progress" count={2}>
        <p>Google auth</p>
      </ListGroup>,
    );
    const band = page.getByRole('button', {name: 'In progress, 2'});

    await expect.element(band).toHaveAttribute('aria-expanded', 'true');
    await expect.element(page.getByText('Google auth')).toBeVisible();
    await band.click();

    await expect.element(band).toHaveAttribute('aria-expanded', 'false');
    await expect.element(page.getByText('Google auth')).not.toBeInTheDocument();
  });

  it('can start closed, with a note after its count', async () => {
    await render(
      <ListGroup title="Cancelled" count={1} defaultOpen={false} note="kept">
        <p>Old task</p>
      </ListGroup>,
    );

    await expect
      .element(page.getByRole('button', {name: 'Cancelled, 1, kept'}))
      .toHaveAttribute('aria-expanded', 'false');
    await expect.element(page.getByText('Old task')).not.toBeInTheDocument();
  });
});

describe('ListRow', () => {
  it('opens from anywhere on it, named by its title', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <ListRow
        id="TUK-12"
        title="Google auth"
        line={<span>Check failed</span>}
        meta={<RowMeta label="work items">1/6</RowMeta>}
        onOpen={onOpen}
      />,
    );

    const title = page.getByRole('button', {name: 'Google auth'});
    const row = page.elementLocator(title.element().parentElement as Element);
    const {width} = (row.element() as HTMLElement).getBoundingClientRect();

    await title.click();
    // Where its line and its meta are, which the opening button lies over.
    await row.click({position: {x: width / 2, y: 19}});
    await row.click({position: {x: width - 30, y: 19}});

    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('shows its actions only while hovered, and they don’t open it', async () => {
    const onOpen = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <ListRow
        title="api"
        onOpen={onOpen}
        actions={
          <button type="button" onClick={onRemove}>
            Remove api
          </button>
        }
      />,
    );
    const remove = page.getByRole('button', {
      name: 'Remove api',
      includeHidden: true,
    });
    const title = page.getByRole('button', {name: 'api', exact: true});

    await userEvent.unhover(title);
    await expect.element(remove).not.toBeVisible();
    await page.getByRole('button', {name: 'api', exact: true}).hover();
    await expect.element(remove).toBeVisible();
    await remove.click();

    expect(onRemove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('is lit and marked as the one shown when open', async () => {
    await render(<ListRow title="Chat 3" open onOpen={() => {}} />);

    const chat = page.getByRole('button', {name: 'Chat 3'});
    await expect.element(chat).toHaveAttribute('aria-current', 'page');
    const row = chat.element().parentElement as Element;
    expect(styleOf(row).backgroundColor).toBe(rgb(HOVER));
  });

  it('names its meta for assistive tech, green when all are done', async () => {
    await render(
      <ListRow
        title="A worktree for each task"
        meta={
          <RowMeta icon={ListChecks} done label="work items">
            4/4
          </RowMeta>
        }
      />,
    );

    const meta = page.getByLabelText('4/4 work items');
    expect(styleOf(meta.element()).color).toBe(rgb(DONE));
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});

describe('EventLine', () => {
  it('shows a failure in red, whose first', async () => {
    await render(
      <EventLine tone="failed" icon={CircleX} of="W1">
        Check failed · pnpm lint, exit 1
      </EventLine>,
    );

    expect(styleOf(page.getByText('W1').element()).color).toBe(rgb(FAILED));
    const text = page.getByText('Check failed · pnpm lint, exit 1').element();
    expect(sameColor(styleOf(text).color, `${FAILED}cc`)).toBe(true);
  });

  it('shows what needs you in orange, a command in mono', async () => {
    await render(
      <EventLine
        tone="needs-you"
        icon={TriangleAlert}
        of="W2"
        code="pnpm db:migrate"
      >
        Asks to run
      </EventLine>,
    );

    const command = page.getByText('pnpm db:migrate').element();
    expect(styleOf(command).color).toBe(rgb(NEEDS_YOU));
    expect(styleOf(command).fontFamily).toContain('Iosevka');
  });

  it('shows what an agent is doing in faint italics', async () => {
    await render(
      <EventLine tone="working" of="W3">
        Ran pnpm test
      </EventLine>,
    );

    const text = styleOf(page.getByText('Ran pnpm test').element());
    expect(text.color).toBe(rgb(FAINT));
    expect(text.fontStyle).toBe('italic');
  });
});

describe('ListEditor', () => {
  function Renaming({
    onConfirm,
    onCancel,
  }: {
    onConfirm: (name: string) => void;
    onCancel: () => void;
  }) {
    const [name, setName] = useState('google-auth');
    return (
      <ListEditor
        icon={Tag}
        hint="Its 1 work item keeps it, under the new name"
        confirmLabel="Rename"
        confirmDisabled={name.trim() === ''}
        onConfirm={() => onConfirm(name)}
        onCancel={onCancel}
      >
        <label>
          Name
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
      </ListEditor>
    );
  }

  it('saves on Enter, with what was typed', async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={() => {}} />);

    await page.getByRole('textbox', {name: 'Name'}).fill('google-oauth');
    await userEvent.keyboard('{Enter}');

    expect(onConfirm).toHaveBeenCalledWith('google-oauth');
    await expect
      .element(page.getByText('Its 1 work item keeps it, under the new name'))
      .toBeVisible();
  });

  it('gives up with Cancel or Esc, saving nothing', async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    const onCancel = vi.fn<() => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={onCancel} />);

    await page.getByRole('button', {name: 'Cancel'}).click();
    await page.getByRole('textbox', {name: 'Name'}).click();
    await userEvent.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("won't save while it is stopped", async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={() => {}} />);

    await page.getByRole('textbox', {name: 'Name'}).fill('');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('button', {name: 'Rename'}))
      .toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
