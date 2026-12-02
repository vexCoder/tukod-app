import {Pencil, Settings, Trash2} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Rail} from '../../layout/Rail';
import {RailButton, RailProject} from './RailSlot';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

const RAISED = '#0d0d0f';

const WORKING = '#e4b64b';

const NEEDS_YOU = '#e5734f';

const HOVER = '#ffffff0f';

const CHIP = '#1e1f23';

const CONTROL_LINE = '#4a4b52';

describe('RailProject', () => {
  it('is its project’s key on a round badge, named by the project', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <RailProject projectKey="LHQ" name="linkhq" onOpen={onOpen} />,
    );
    const slot = page.getByRole('button', {name: 'linkhq'});

    await slot.click();

    expect(onOpen).toHaveBeenCalledOnce();
    await expect.element(slot).toHaveTextContent('LHQ');
    const badge = page.getByText('LHQ').element();
    expect(styleOf(badge).backgroundColor).toBe(rgb(RAISED));
    expect(styleOf(badge).borderRadius).toBe('9999px');
  });

  it('is a 32 badge in a 48 slot, 8 from its top', async () => {
    await render(
      <Rail>
        <RailProject projectKey="LHQ" name="linkhq" />
      </Rail>,
    );

    const slot = page.getByRole('button', {name: 'linkhq'}).element();
    const badge = page.getByText('LHQ').element();
    const slotBox = slot.getBoundingClientRect();
    const badgeBox = badge.getBoundingClientRect();
    expect(slotBox.height).toBe(48);
    expect([badgeBox.width, badgeBox.height]).toEqual([32, 32]);
    expect(badgeBox.top - slotBox.top).toBe(8);
  });

  it('is lit and marked current while open', async () => {
    await render(<RailProject projectKey="TUK" name="tukod" open />);

    const slot = page.getByRole('button', {name: 'tukod'});
    await expect.element(slot).toHaveAttribute('aria-current', 'page');
    expect(styleOf(page.getByText('TUK').element()).backgroundColor).toBe(
      rgb(ACCENT),
    );
  });

  it('says, with a dot, whether its agents are working or need you', async () => {
    await render(
      <Rail>
        <RailProject projectKey="TUK" name="tukod" activity="working" />
        <RailProject projectKey="PIX" name="pixel" activity="needs-you" />
      </Rail>,
    );

    const dotOf = (name: string) =>
      page
        .getByRole('button', {name})
        .element()
        .querySelector('[data-activity]') as Element;
    expect(styleOf(dotOf('tukod, working')).backgroundColor).toBe(rgb(WORKING));
    expect(styleOf(dotOf('pixel, needs you')).backgroundColor).toBe(
      rgb(NEEDS_YOU),
    );
  });

  it('can be a link to its project', async () => {
    await render(
      <RailProject
        projectKey="TUK"
        name="tukod"
        render={<a href="#/projects/p1" />}
      />,
    );

    await expect
      .element(page.getByRole('link', {name: 'tukod'}))
      .toHaveAttribute('href', '#/projects/p1');
  });
});

describe('RailProject’s menu', () => {
  function Projects({onRemove}: {onRemove: () => void}) {
    return (
      <Rail>
        <RailProject projectKey="TUK" name="tukod" open />
        <RailProject
          projectKey="LHQ"
          name="linkhq"
          actions={[
            {label: 'Edit project', icon: Pencil, onSelect: () => {}},
            {
              label: 'Remove project…',
              icon: Trash2,
              danger: true,
              onSelect: onRemove,
            },
          ]}
        />
      </Rail>
    );
  }

  it('opens on a right-click, 4 right of the rail and level with the badge, and runs what is chosen', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<Projects onRemove={onRemove} />);
    const rail = page.getByRole('navigation', {name: 'Projects'}).element();
    const badge = page.getByText('LHQ').element();

    await page.getByRole('button', {name: 'linkhq'}).click({button: 'right'});
    const menu = page.getByRole('menu');
    await expect.element(menu).toBeVisible();
    // Once it has scaled out.
    await expect
      .poll(() => menu.element().getBoundingClientRect().width)
      .toBe(208);
    const at = menu.element().getBoundingClientRect();
    expect(at.left).toBe(rail.getBoundingClientRect().right + 4);
    expect(at.top).toBe(badge.getBoundingClientRect().top);
    await page.getByRole('menuitem', {name: 'Remove project…'}).click();

    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('turns its badge into a chip ringed in the control line while its menu is open', async () => {
    await render(<Projects onRemove={() => {}} />);
    const badge = page.getByText('LHQ').element();

    await page.getByRole('button', {name: 'linkhq'}).click({button: 'right'});
    await expect.element(page.getByRole('menu')).toBeVisible();

    expect(styleOf(badge).backgroundColor).toBe(rgb(CHIP));
    expect(styleOf(badge).borderTopColor).toBe(rgb(CONTROL_LINE));
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    expect(styleOf(badge).backgroundColor).toBe(rgb(RAISED));
  });

  it('has no menu without actions', async () => {
    await render(<Projects onRemove={() => {}} />);

    await page.getByRole('button', {name: 'tukod'}).click({button: 'right'});

    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  });
});

describe('RailButton', () => {
  it('is named by what it opens, lit while that is shown', async () => {
    await render(<RailButton icon={Settings} label="Settings" open />);

    const settings = page.getByRole('button', {name: 'Settings'});
    await expect.element(settings).toHaveAttribute('aria-current', 'page');
    const badge = settings.element().firstElementChild as Element;
    expect(styleOf(badge).backgroundColor).toBe(rgb(HOVER));
  });
});
