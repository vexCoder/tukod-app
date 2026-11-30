import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, slowFrames, styleOf} from '../../test-utils';
import {Avatar} from './Avatar';
import {COLUMN_COLORS, ColumnMark} from './ColumnMark';
import {Key} from './Key';
import {Status} from './Status';
import {Tag} from './Tag';
import {TagPicker} from './TagPicker';
import {WhereTag} from './WhereTag';

// The design's colours (design/tukod.figcraft, Design system › Colours).
const HUE = {
  gray: '#8a8b91',
  red: '#e5534b',
  orange: '#e5734f',
  amber: '#e4b64b',
  green: '#4cb782',
  teal: '#2ba8a8',
  blue: '#4c8df6',
  indigo: '#6b76db',
  purple: '#a784e0',
  pink: '#d9579b',
};
const CHIP = '#1e1f23';
const CONTROL = '#1a1b1e';
const EDGE = '#1e1f23';

describe('Tag', () => {
  it('shows its name and count, filled', async () => {
    await render(<Tag name="api" count={2} />);

    const tag = page.getByText('api2');
    await expect.element(tag).toBeInTheDocument();
    expect(styleOf(tag.element()).backgroundColor).toBe(rgb(CHIP));
    expect(page.getByRole('button').elements()).toEqual([]);
  });

  it('is outlined, not filled, when quiet', async () => {
    await render(<Tag name="api" quiet />);

    const style = styleOf(page.getByText('api').element());
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.borderTopColor).toBe(rgb(EDGE));
    expect(style.borderTopWidth).toBe('1px');
  });

  it('takes itself off with its ×, named for the tag', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<Tag name="db" onRemove={onRemove} />);

    await page.getByRole('button', {name: 'Remove db'}).click();

    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe('ColumnMark', () => {
  it('fills its 8px square with each column colour of the palette', async () => {
    await render(
      <div>
        {COLUMN_COLORS.map(color => (
          <ColumnMark key={color} color={color} />
        ))}
      </div>,
    );

    for (const color of COLUMN_COLORS) {
      const mark = page.getByRole('img', {name: color, exact: true});
      const style = styleOf(mark.element());
      expect(style.backgroundColor).toBe(rgb(HUE[color]));
      expect([style.width, style.height]).toEqual(['8px', '8px']);
    }
  });

  it('offers the backend’s ten names, gray first', () => {
    expect(COLUMN_COLORS).toEqual(Object.keys(HUE));
  });

  it('shows what it marks beside it, and is then only decoration', async () => {
    await render(<ColumnMark color="amber">In progress</ColumnMark>);

    await expect.element(page.getByText('In progress')).toBeInTheDocument();
    expect(page.getByRole('img').elements()).toEqual([]);
  });
});

describe('Status', () => {
  it('names each status in a word, its icon in the status colour', async () => {
    const cases = [
      ['planning', 'Planning', '#8a8b91'],
      ['in_progress', 'In progress', HUE.amber],
      ['done', 'Done', HUE.green],
      ['approved', 'Approved', HUE.indigo],
      ['cancelled', 'Cancelled', '#5a5b61'],
      ['working', 'working', HUE.amber],
      ['waiting', 'waiting', HUE.orange],
      ['idle', 'idle', '#5a5b61'],
    ] as const;
    await render(
      <div>
        {cases.map(([status]) => (
          <Status key={status} status={status} />
        ))}
      </div>,
    );

    for (const [, word, color] of cases) {
      const status = page.getByText(word, {exact: true});
      const icon = status.element().querySelector('svg');
      expect(icon && styleOf(icon).color).toBe(rgb(color));
    }
  });

  it('spins while a chat is working, and only then', async () => {
    await render(
      <div>
        <Status status="working" />
        <Status status="waiting" />
      </div>,
    );

    const iconOf = (word: string) =>
      page.getByText(word, {exact: true}).element().querySelector('svg');
    expect(styleOf(iconOf('working') as Element).animationName).toBe('spin');
    expect(styleOf(iconOf('waiting') as Element).animationName).toBe('none');
  });

  it('is an image named by its status when only its icon shows', async () => {
    await render(<Status status="waiting" iconOnly />);

    await expect
      .element(page.getByRole('img', {name: 'waiting'}))
      .toBeInTheDocument();
    expect(page.getByText('waiting').elements()).toEqual([]);
  });
});

describe('Avatar', () => {
  it('is a round 26px image named for who it is, the accent only for you', async () => {
    await render(
      <div>
        <Avatar kind="you" label="You" />
        <Avatar kind="agent" label="Claude Code" />
        <Avatar kind="board" label="The board" />
      </div>,
    );

    const you = styleOf(page.getByRole('img', {name: 'You'}).element());
    expect(you.backgroundColor).toBe(rgb(HUE.indigo));
    expect([you.width, you.height, you.borderRadius]).toEqual([
      '26px',
      '26px',
      '9999px',
    ]);
    for (const name of ['Claude Code', 'The board']) {
      const other = page.getByRole('img', {name}).element();
      expect(styleOf(other).backgroundColor).toBe(rgb(CONTROL));
    }
  });

  it('marks another agent in purple', async () => {
    await render(<Avatar kind="other" label="Claude Code on W1" />);

    const avatar = page.getByRole('img', {name: 'Claude Code on W1'});
    expect(styleOf(avatar.element()).color).toBe(rgb(HUE.purple));
  });
});

describe('WhereTag', () => {
  it('says where the person was', async () => {
    await render(<WhereTag on="TUK-12" place="Board" />);

    await expect
      .element(page.getByText('on TUK-12 · Board'))
      .toBeInTheDocument();
  });

  it('shows a key in mono, and drops itself with its ×', async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <WhereTag
        on="rule.never-call-xero"
        code
        place="Overview"
        onRemove={onRemove}
      />,
    );

    const key = page.getByText('rule.never-call-xero', {exact: true});
    expect(styleOf(key.element()).fontFamily).toContain('Iosevka');
    await page.getByRole('button', {name: "Don't say where you are"}).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe('Key', () => {
  it('shows the key in mono', async () => {
    await render(<Key>Esc</Key>);

    const key = page.getByText('Esc');
    expect(key.element().tagName).toBe('KBD');
    expect(styleOf(key.element()).fontFamily).toContain('Iosevka');
  });
});

describe('Status, as only its icon', () => {
  it('swaps in the new status’s icon, coming in from small and faint', async () => {
    function Changing() {
      const [status, setStatus] = useState<'planning' | 'in_progress'>(
        'planning',
      );
      return (
        <div>
          <button type="button" onClick={() => setStatus('in_progress')}>
            Start
          </button>
          <Status status={status} iconOnly />
        </div>
      );
    }
    await render(<Changing />);
    const icon = () => document.querySelector('[data-status] svg')!;
    const before = icon();

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.element(page.getByLabelText('In progress')).toBeVisible();
    expect(icon()).not.toBe(before);
    expect(styleOf(icon()).transitionProperty).toContain('opacity');
    expect(styleOf(icon()).transitionProperty).toContain('scale');
  });
});

describe('TagPicker', () => {
  function Picked() {
    const [value, setValue] = useState<string[]>([]);
    return (
      <TagPicker
        tags={[
          {id: 't1', label: 'auth'},
          {id: 't2', label: 'db'},
        ]}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  const plus = () => page.getByRole('button', {name: 'Add a tag'});
  const find = () => page.getByRole('combobox', {name: 'Find a tag'});

  /** Opens the list from its +, then closes it with Escape. */
  async function openAndEscape() {
    await plus().click();
    await expect.element(find()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(find()).not.toBeInTheDocument();
  }

  it('gives focus back to its + when the list closes', async () => {
    await render(<Picked />);

    await openAndEscape();

    await expect.element(plus()).toHaveFocus();
  });

  it('gives focus back to its + on a busy machine too, when its frames are slow', async () => {
    await render(<Picked />);
    const stop = slowFrames(20);
    try {
      await openAndEscape();

      await expect.element(plus()).toHaveFocus();
    } finally {
      stop();
    }
  });
});
