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
import {SlideIn, SlideList} from './SlideList';
import {TagPicker} from '../marks/TagPicker';
import {EditPanel} from '../forms/EditPanel';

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

    await expect.poll(() => onCancel.mock.calls.length).toBe(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes only a tag list with Esc, then gives up with the next', async () => {
    const onCancel = vi.fn<() => void>();
    function Tagging() {
      const [tags, setTags] = useState<string[]>([]);
      return (
        <ListEditor
          icon={Tag}
          confirmLabel="Save"
          onConfirm={() => {}}
          onCancel={onCancel}
        >
          <TagPicker
            tags={[{id: 't1', label: 'db'}]}
            value={tags}
            onValueChange={setTags}
          />
        </ListEditor>
      );
    }
    await render(<Tagging />);

    await page.getByRole('button', {name: 'Add a tag'}).click();
    await expect.element(page.getByRole('option', {name: 'db'})).toBeVisible();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('option', {name: 'db'}))
      .not.toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
    await page.getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();
    (page.getByRole('button', {name: 'Save'}).element() as HTMLElement).focus();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => onCancel.mock.calls.length).toBe(1);
  });

  it('sits its icon beside the first row of fields, the rest under it', async () => {
    await render(
      <ListEditor
        icon={Tag}
        confirmLabel="Save"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <input aria-label="Label" className="h-27" />
        <input aria-label="Value" className="h-27" />
      </ListEditor>,
    );
    const icon = document.querySelector('form svg')!.getBoundingClientRect();
    const label = page
      .getByLabelText('Label')
      .element()
      .getBoundingClientRect();
    const value = page
      .getByLabelText('Value')
      .element()
      .getBoundingClientRect();

    expect(icon.bottom).toBeLessThanOrEqual(label.bottom);
    expect(icon.top).toBeGreaterThanOrEqual(label.top);
    expect(value.left).toBe(label.left);
    expect(value.top).toBeGreaterThan(label.bottom);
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

describe('rows in a group', () => {
  it('line up past the band’s chevron, and stand at the edge outside one', async () => {
    await render(
      <div>
        <ListGroup title="In progress" count={1}>
          <ListRow id="TUK-12" title="Google auth" />
        </ListGroup>
        <ListRow id="TUK-9" title="Stop test runs" />
      </div>,
    );
    const row = (title: string) =>
      page.getByText(title).element().closest('[data-open], div.group')!;

    await expect.element(page.getByText('Google auth')).toBeVisible();
    expect(styleOf(row('Google auth')).paddingLeft).toBe('40px');
    expect(styleOf(row('Stop test runs')).paddingLeft).toBe('20px');
  });
});

describe('RowMeta in a column', () => {
  it('takes its column’s width, right-aligned, so every row’s meta lines up', async () => {
    await render(
      <div className="flex">
        <RowMeta width={48} label="work items">
          1/6
        </RowMeta>
        <RowMeta>feat</RowMeta>
      </div>,
    );

    /** How far the words end from their meta's right edge. */
    const gapRight = (meta: Element) => {
      const words = document.createRange();
      words.selectNodeContents(meta);
      return (
        meta.getBoundingClientRect().right - words.getBoundingClientRect().right
      );
    };
    const column = page.getByLabelText('1/6 work items').element();
    expect(styleOf(column).width).toBe('48px');
    expect(gapRight(column)).toBeLessThan(1);
    // Without a column it is only as wide as its words.
    expect(gapRight(page.getByText('feat').element())).toBeLessThan(1);
    expect(column.getBoundingClientRect().width).toBe(48);
  });
});

describe('a working event line', () => {
  it('shimmers while its agent works, and only then', async () => {
    await render(
      <div>
        <EventLine tone="working" of="W1">
          Ran pnpm test
        </EventLine>
        <EventLine tone="quiet" of="W2">
          Finished
        </EventLine>
      </div>,
    );

    await expect
      .poll(
        () =>
          styleOf(page.getByText('Ran pnpm test').element()).backgroundImage,
      )
      .toContain('gradient');
    expect(styleOf(page.getByText('Finished').element()).backgroundImage).toBe(
      'none',
    );
  });
});

describe('EditPanel', () => {
  it('closes only a tag list with Esc, keeping the edit open', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <EditPanel onConfirm={() => {}} onCancel={onCancel}>
        <TagPicker
          tags={[{id: 't1', label: 'db'}]}
          value={[]}
          onValueChange={() => {}}
        />
      </EditPanel>,
    );

    await page.getByRole('button', {name: 'Add a tag'}).click();
    await expect.element(page.getByRole('option', {name: 'db'})).toBeVisible();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('option', {name: 'db'}))
      .not.toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('RowMeta’s number', () => {
  it('ticks to its new count, as a tag’s counts do when something is tagged', async () => {
    function Tagging() {
      const [facts, setFacts] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setFacts(8)}>
            Tag
          </button>
          <RowMeta label="facts">{facts}</RowMeta>
        </div>
      );
    }
    await render(<Tagging />);
    const shown = () => page.getByLabelText(/facts$/).element().textContent;

    expect(shown()).toBe('1');
    await page.getByRole('button', {name: 'Tag'}).click();
    const seen = new Set<string>();
    const start = performance.now();
    while (performance.now() - start < 800) {
      seen.add(shown() ?? '');
      await new Promise(requestAnimationFrame);
    }

    expect([...seen].some(n => Number(n) > 1 && Number(n) < 8)).toBe(true);
    expect(shown()).toBe('8');
    await expect.element(page.getByLabelText('8 facts')).toBeVisible();
  });
});

/** A list of these items, each its own SlideIn. */
function List({items}: {items: string[]}) {
  return (
    <ul aria-label="Items">
      <SlideList>
        {items.map(item => (
          <SlideIn key={item} as="li">
            {item}
          </SlideIn>
        ))}
      </SlideList>
    </ul>
  );
}

interface Look {
  opacity: number;
  /** How far down it is moved, in pixels. */
  y: number;
}

/**
 * How the item reads `item` looks, frame by frame, for `ms` from now: from
 * the frame it first shows.
 */
function watch(item: string, ms = 400): Promise<Look[]> {
  const seen: Look[] = [];
  const until = performance.now() + ms;
  return new Promise(resolve => {
    const frame = () => {
      const element = [...document.querySelectorAll('li')].find(
        li => li.textContent === item,
      );
      if (element) {
        const style = getComputedStyle(element);
        seen.push({
          opacity: Number(style.opacity),
          y: new DOMMatrix(style.transform).m42,
        });
      }
      if (performance.now() < until) requestAnimationFrame(frame);
      else resolve(seen);
    };
    frame();
  });
}

const listed = () =>
  page
    .getByRole('listitem')
    .elements()
    .map(item => item.textContent);

describe('SlideList and SlideIn', () => {
  it('shows what is there at first in place, without moving it', async () => {
    const watched = watch('Build');
    await render(<List items={['Build', 'Test']} />);

    const seen = await watched;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(look => look.opacity === 1 && look.y === 0)).toBe(true);
    expect(listed()).toEqual(['Build', 'Test']);
  });

  it('slides in what is added, from below, faded', async () => {
    const screen = await render(<List items={['Build']} />);

    const watched = watch('Lint');
    await screen.rerender(<List items={['Build', 'Lint']} />);

    const seen = await watched;
    expect(seen[0]!.opacity).toBeLessThan(0.5);
    expect(seen[0]!.y).toBeGreaterThan(4);
    expect(seen.at(-1)).toEqual({opacity: 1, y: 0});
    expect(listed()).toEqual(['Build', 'Lint']);
  });

  it('fades out what leaves, then takes it away', async () => {
    const screen = await render(<List items={['Build', 'Lint']} />);

    const watched = watch('Lint', 120);
    await screen.rerender(<List items={['Build']} />);

    const seen = await watched;
    expect(Math.min(...seen.map(look => look.opacity))).toBeLessThan(1);
    await expect.poll(listed).toEqual(['Build']);
  });

  it('is a div unless asked to be a list item', async () => {
    await render(
      <SlideList>
        <SlideIn key="a">A row</SlideIn>
      </SlideList>,
    );

    await expect.element(page.getByText('A row')).toBeVisible();
    expect(page.getByText('A row').element().tagName).toBe('DIV');
    expect(page.getByRole('listitem').elements()).toEqual([]);
  });
});
