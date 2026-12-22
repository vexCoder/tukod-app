import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../../test-layout';
import {rgb, styleOf} from '../../test-utils';
import {WindowToggle} from '../actions/WindowCell';
import {MessageSquare} from 'lucide-react';
import {
  CellDot,
  type SessionRow,
  SessionsButton,
  type SessionsButtonProps,
} from './SessionsButton';

const WORKING = '#e4b64b';
const NEEDS_YOU = '#e5734f';
const ON_ACCENT = '#050505';
const PRIMARY = '#e6e6e8';
const FAINT = '#5a5b61';

const BUILD: SessionRow = {
  id: 's2',
  projectKey: 'TUK',
  name: 'TUK-12 · Build · W2',
  status: 'working',
};
const CHAT: SessionRow = {
  id: 's1',
  projectKey: 'LHQ',
  name: 'linkhq · Chat',
  status: 'waiting',
};

/** The cell at the right end of a window bar, as the app puts it. */
function Bar(props: Partial<SessionsButtonProps>) {
  return (
    <div className="flex justify-end" data-testid="bar">
      <SessionsButton
        sessions={[]}
        onOpen={() => {}}
        onStop={() => {}}
        onStopAll={() => {}}
        {...props}
      />
      {/* Chat, Minimise, Maximise and Close. */}
      <span className="w-184 shrink-0" />
    </div>
  );
}

const button = () => page.getByRole('button', {name: /^Sessions/});
const list = () => page.getByRole('dialog', {name: 'Running sessions'});
const badge = () => button().element().querySelector('[data-slot="badge"]');

describe('SessionsButton', () => {
  it('is hidden while no agent runs or waits on you, and comes back with one', async () => {
    const screen = await render(<Bar />);
    await expect.element(page.getByTestId('bar')).toBeInTheDocument();
    expect(button().elements()).toEqual([]);

    await screen.rerender(<Bar sessions={[BUILD]} />);
    await expect.element(button()).toHaveAccessibleName('Sessions, 1 running');

    await screen.rerender(<Bar sessions={[CHAT]} />);
    await expect
      .element(button())
      .toHaveAccessibleName('Sessions, 1 running, 1 waiting on you');

    await screen.rerender(<Bar />);
    await expect.element(button()).not.toBeInTheDocument();
  });

  it('is a 46 × 48 cell with the robot, 16, drawn in lines', async () => {
    await render(<Bar sessions={[BUILD]} />);

    expect(box(button().element()).width).toBe(46);
    expect(box(button().element()).height).toBe(48);
    const glyph = button().element().querySelector('svg')!;
    expect(glyph.classList).toContain('lucide-bot');
    expect(box(glyph).width).toBe(16);
    expect(styleOf(glyph).stroke).toBe(rgb(PRIMARY));
    expect(styleOf(glyph).fill).toBe('none');
  });

  it('counts the running sessions in an amber badge, 14 high at x 25, y 9', async () => {
    await render(
      <Bar
        sessions={[BUILD, {...BUILD, id: 's3', name: 'TUK-12 · Review · W1'}]}
      />,
    );

    await expect.element(button()).toHaveAccessibleName('Sessions, 2 running');
    const cell = box(button().element());
    const mark = box(badge()!);
    expect(badge()!.textContent).toBe('2');
    expect(mark.left - cell.left).toBe(25);
    expect(mark.top - cell.top).toBe(9);
    expect(mark.height).toBe(14);
    expect(styleOf(badge()!).backgroundColor).toBe(rgb(WORKING));
    expect(styleOf(badge()!).color).toBe(rgb(ON_ACCENT));
    expect(styleOf(badge()!).fontSize).toBe('10px');
    expect(styleOf(badge()!).fontWeight).toBe('600');
  });

  it('turns the badge orange when any session waits on you, pulsing once', async () => {
    const screen = await render(<Bar sessions={[BUILD]} />);
    expect(badge()!.className).not.toContain('animate-pulse-once');

    await screen.rerender(<Bar sessions={[CHAT, BUILD]} />);

    await expect
      .element(button())
      .toHaveAccessibleName('Sessions, 2 running, 1 waiting on you');
    expect(styleOf(badge()!).backgroundColor).toBe(rgb(NEEDS_YOU));
    expect(badge()!.className).toContain('animate-pulse-once');
  });

  it('drops the list 400 wide, its right edge on the button’s, 4 below the bar', async () => {
    // A window wide enough that it never has to shift to fit.
    await page.viewport(900, 600);
    await render(<Bar sessions={[CHAT, BUILD]} />);

    await button().click();

    await expect.element(list()).toBeVisible();
    const cell = box(button().element());
    // Once it has scaled out.
    await expect.poll(() => box(list().element()).width).toBe(400);
    expect(box(list().element()).right).toBe(cell.right);
    expect(box(list().element()).top - cell.bottom).toBe(4);
  });

  it('lists each session as given, with its project, what it is and its state', async () => {
    await render(<Bar sessions={[CHAT, BUILD]} />);

    await button().click();

    await expect.element(list().getByText('every project')).toBeVisible();
    // Once it has scaled out.
    await expect.poll(() => box(list().element()).width).toBe(400);
    expect(list().getByText('Running sessions').element().textContent).toBe(
      'Running sessions',
    );
    expect(
      list().element().querySelector('[data-slot="count"]')?.textContent,
    ).toBe('2');
    const rows = list().getByRole('listitem').elements();
    expect(rows.map(r => r.textContent)).toEqual([
      'LHQlinkhq · Chatwaiting on you',
      'TUKTUK-12 · Build · W2working',
    ]);
    expect(box(rows[0]!).height).toBe(36);
    const waiting = list().getByText('waiting on you').element();
    expect(styleOf(waiting).color).toBe(rgb(NEEDS_YOU));
    const working = list().getByText('working', {exact: true}).element();
    expect(styleOf(working).color).toBe(rgb(FAINT));
    const dots = rows.map(r => r.querySelector('[data-slot="dot"]')!);
    expect(styleOf(dots[0]!).backgroundColor).toBe(rgb(NEEDS_YOU));
    expect(styleOf(dots[1]!).backgroundColor).toBe(rgb(WORKING));
    expect(dots[1]!.className).toContain('animate-breathe');
    expect(dots[0]!.className).not.toContain('animate-breathe');
    const key = list().getByText('LHQ').element();
    expect(box(key).width).toBe(30);
    expect(styleOf(key).color).toBe(rgb(FAINT));
  });

  it('opens a session from its row and closes; its Stop only stops it', async () => {
    const onOpen = vi.fn<(id: string) => void>();
    const onStop = vi.fn<(id: string) => void>();
    await render(
      <Bar sessions={[CHAT, BUILD]} onOpen={onOpen} onStop={onStop} />,
    );

    await button().click();
    await list()
      .getByRole('button', {name: 'Stop TUK-12 · Build · W2'})
      .click();
    expect(onStop).toHaveBeenCalledWith('s2');
    expect(onOpen).not.toHaveBeenCalled();
    await expect.element(list()).toBeVisible();

    await list()
      .getByRole('button', {name: 'linkhq · Chat, waiting on you'})
      .click();
    expect(onOpen).toHaveBeenCalledWith('s1');
    await expect.element(list()).not.toBeInTheDocument();
  });

  it('stops every session from Stop all, with no confirm', async () => {
    const onStopAll = vi.fn<() => void>();
    await render(<Bar sessions={[CHAT, BUILD]} onStopAll={onStopAll} />);

    await button().click();
    const stopAll = list().getByRole('button', {name: /^Stop all/});
    await expect
      .element(stopAll)
      .toHaveTextContent("Stop all2 sessions, and what's queued");
    await expect.poll(() => box(stopAll.element()).height).toBe(38);
    await stopAll.click();

    expect(onStopAll).toHaveBeenCalledTimes(1);
    for (const dot of list().element().querySelectorAll('[data-slot="dot"]')) {
      expect(dot.className).toContain('opacity-0');
    }
  });

  it('closes its list with the last session, and stays closed when another starts', async () => {
    const screen = await render(<Bar sessions={[BUILD]} />);
    await button().click();
    await expect.element(list()).toBeVisible();

    await screen.rerender(<Bar />);
    await expect.element(list()).not.toBeInTheDocument();

    await screen.rerender(<Bar sessions={[CHAT]} />);
    await expect.element(button()).toHaveAttribute('aria-expanded', 'false');
    expect(list().elements()).toEqual([]);
  });

  it('stops the list at 320 high, scrolling under its head and Stop all', async () => {
    const many = Array.from({length: 12}, (_, n) => ({
      ...BUILD,
      id: `s${n}`,
      name: `TUK-12 · Build · W${n + 1}`,
    }));
    await render(<Bar sessions={many} />);

    await button().click();

    const rows = list().getByRole('list').element();
    await expect.poll(() => box(rows).height).toBe(320);
    expect(rows.scrollHeight).toBeGreaterThan(320);
    expect(styleOf(rows).overflowY).toBe('auto');
  });

  it('closes on Esc, and on the button again', async () => {
    await render(<Bar sessions={[BUILD]} />);

    await button().click();
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(list()).not.toBeInTheDocument();

    await button().click();
    await expect.element(list()).toBeVisible();
    await button().click();
    await expect.element(list()).not.toBeInTheDocument();
  });

  it('takes a 16px image in its glyph’s place', async () => {
    const pixel =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    await render(<Bar sessions={[BUILD]} glyph={<img src={pixel} alt="" />} />);

    const image = button().element().querySelector('img')!;
    expect(button().element().querySelector('svg')).toBeNull();
    expect(box(image).width).toBe(16);
    expect(box(image).height).toBe(16);
  });
});

describe('CellDot', () => {
  const chat = (dot: 'reply' | 'waiting' | null) => (
    <CellDot dot={dot}>
      <WindowToggle
        icon={MessageSquare}
        label="Chat"
        pressed={false}
        onPressedChange={() => {}}
      />
    </CellDot>
  );

  it('marks nothing without a dot', async () => {
    await render(chat(null));

    await expect
      .element(page.getByRole('button', {name: 'Chat'}))
      .toBeVisible();
    expect(page.getByRole('img', {name: /reply|waiting/i}).elements()).toEqual(
      [],
    );
  });

  it('draws a new reply’s dot, 8 round in text/primary at x 28, y 14 in the cell', async () => {
    await render(chat('reply'));

    const dot = page.getByRole('img', {name: 'New reply'}).element();
    const cell = box(page.getByRole('button', {name: 'Chat'}).element());
    expect(box(dot).left - cell.left).toBe(28);
    expect(box(dot).top - cell.top).toBe(14);
    expect(box(dot).width).toBe(8);
    expect(box(dot).height).toBe(8);
    expect(styleOf(dot).backgroundColor).toBe(rgb(PRIMARY));
  });

  it('draws it orange when the chat waits on you', async () => {
    await render(chat('waiting'));

    const dot = page.getByRole('img', {name: 'Waiting on you'}).element();
    expect(styleOf(dot).backgroundColor).toBe(rgb(NEEDS_YOU));
  });
});
