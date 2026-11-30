import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import {BoardLayout} from './BoardLayout';
import {CanvasLayout} from './CanvasLayout';
import {CenteredLayout} from './CenteredLayout';
import {DocumentLayout} from './DocumentLayout';
import {EmptyLayout} from './EmptyLayout';
import {ListLayout} from './ListLayout';
import {SplitLayout} from './SplitLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

/** An element's padding, top, right, bottom and left, in pixels. */
function padding(element: Element): [number, number, number, number] {
  const style = styleOf(element);
  return [
    parseFloat(style.paddingTop),
    parseFloat(style.paddingRight),
    parseFloat(style.paddingBottom),
    parseFloat(style.paddingLeft),
  ];
}

const box = (element: Element) => element.getBoundingClientRect();
const byText = (text: string) => page.getByText(text, {exact: true}).element();

/** A page area of the given size, like the one between the sidebar and the chat. */
function Area({
  width = 800,
  height = 600,
  children,
}: {
  width?: number;
  height?: number;
  children: React.ReactNode;
}) {
  return (
    <div data-testid="area" style={{width, height, overflow: 'auto'}}>
      {children}
    </div>
  );
}
const area = () => page.getByTestId('area').element();

describe('ListLayout', () => {
  it('lays its rows edge to edge, 6 above the first and 20 below the last', async () => {
    await render(
      <Area>
        <ListLayout>
          <p>Google auth</p>
          <p>Board</p>
        </ListLayout>
      </Area>,
    );

    const rows = byText('Google auth').parentElement!;
    expect(padding(rows)).toEqual([6, 0, 20, 0]);
    expect(box(byText('Google auth')).width).toBe(800);
  });

  it('shows its empty state instead of the rows, at the page’s padding', async () => {
    await render(
      <Area>
        <ListLayout empty={<p>No tags yet</p>}>
          <p>Google auth</p>
        </ListLayout>
      </Area>,
    );

    await expect.element(page.getByText('No tags yet')).toBeVisible();
    await expect.element(page.getByText('Google auth')).not.toBeInTheDocument();
    expect(padding(byText('No tags yet').parentElement!)).toEqual([
      28, 48, 40, 48,
    ]);
  });

  it('fades its empty state out as the first row comes', async () => {
    function Tags() {
      const [tags, setTags] = useState<string[]>([]);
      return (
        <>
          <button type="button" onClick={() => setTags(['auth'])}>
            Add
          </button>
          <ListLayout empty={tags.length === 0 && <p>No tags yet</p>}>
            {tags.map(tag => (
              <p key={tag}>{tag}</p>
            ))}
          </ListLayout>
        </>
      );
    }
    await render(<Tags />);

    await page.getByRole('button', {name: 'Add'}).click();

    await expect.element(page.getByText('auth')).toBeVisible();
    const empty = byText('No tags yet');
    expect(
      Number(styleOf(empty.parentElement!.parentElement!).opacity),
    ).toBeLessThan(1);
    await expect.element(page.getByText('No tags yet')).not.toBeInTheDocument();
  });

  it('says what the screen couldn’t do over the rows, a line each, read out', async () => {
    await render(
      <Area>
        <ListLayout notice={['The tag is in use', 'The tag is gone']}>
          <p>Google auth</p>
        </ListLayout>
      </Area>,
    );

    const notice = page.getByRole('alert');
    await expect
      .element(notice)
      .toHaveTextContent('The tag is in useThe tag is gone');
    expect(notice.element().querySelectorAll('p')).toHaveLength(2);
    expect(padding(notice.element())).toEqual([8, 20, 8, 20]);
    expect(box(notice.element()).bottom <= box(byText('Google auth')).top).toBe(
      true,
    );
  });

  it('says it over the empty state too', async () => {
    await render(
      <ListLayout notice="The tags didn’t load" empty={<p>No tags yet</p>} />,
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The tags didn’t load');
  });

  it('shows no notice while all is well', async () => {
    await render(
      <ListLayout notice={null}>
        <p>Google auth</p>
      </ListLayout>,
    );

    await expect.element(page.getByText('Google auth')).toBeVisible();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });
});

describe('EmptyLayout', () => {
  it('pads its empty state 28 above, 48 each side and 40 below', async () => {
    await render(
      <Area>
        <EmptyLayout>
          <p>This task is gone</p>
        </EmptyLayout>
      </Area>,
    );

    expect(padding(byText('This task is gone').parentElement!)).toEqual([
      28, 48, 40, 48,
    ]);
  });
});

describe('DocumentLayout', () => {
  it('pads the page 28, 48 and 40, with 32 between its head and each section, filling the width', async () => {
    await render(
      <Area width={1000}>
        <DocumentLayout
          notice="The task didn’t start"
          head={<h1>Google auth</h1>}
        >
          <section>Goals</section>
          <section>Milestones</section>
        </DocumentLayout>
      </Area>,
    );

    const notice = page.getByRole('alert').element();
    const head = byText('Google auth');
    const goals = byText('Goals');
    const milestones = byText('Milestones');
    expect(padding(head.parentElement!)).toEqual([28, 48, 40, 48]);
    expect(box(head).top - box(notice).bottom).toBe(32);
    expect(box(goals).top - box(head).bottom).toBe(32);
    expect(box(milestones).top - box(goals).bottom).toBe(32);
    expect(box(goals).width).toBe(1000 - 2 * 48);
  });
});

describe('SplitLayout', () => {
  it('lays the main column beside its 320-wide panel', async () => {
    await render(
      <Area width={1152}>
        <SplitLayout
          label="W1 Refresh tokens"
          notice="It didn’t start"
          side={<aside aria-label="Properties">Status</aside>}
        >
          <h1>Refresh tokens</h1>
          <p>Comments</p>
        </SplitLayout>
      </Area>,
    );

    const main = page.getByRole('article', {name: 'W1 Refresh tokens'});
    expect(padding(main.element())).toEqual([28, 56, 40, 56]);
    const notice = main.getByRole('alert').element();
    expect(box(byText('Refresh tokens')).top - box(notice).bottom).toBe(28);
    expect(
      box(byText('Comments')).top - box(byText('Refresh tokens')).bottom,
    ).toBe(28);
    const side = page
      .getByRole('complementary', {name: 'Properties'})
      .element().parentElement!;
    expect(box(side).width).toBe(320);
    expect(padding(side)).toEqual([24, 20, 24, 20]);
    expect(box(main.element()).width).toBe(1152 - 320);
  });

  it('keeps its panel in view as the page scrolls', async () => {
    await render(
      <Area height={400}>
        <SplitLayout label="W1" side={<p>Status</p>}>
          <div style={{height: 2000}}>Comments</div>
        </SplitLayout>
      </Area>,
    );
    const top = box(area()).top;

    area().scrollTop = 1000;

    await expect.poll(() => area().scrollTop).toBe(1000);
    expect(box(byText('Status').parentElement!).top).toBe(top);
  });
});

describe('BoardLayout', () => {
  it('pads its columns 12 above and 14 at the sides and below, under its notice', async () => {
    await render(
      <Area>
        <BoardLayout notice={['W1 didn’t start: no prompt', 'W2 didn’t start']}>
          <div>Columns</div>
        </BoardLayout>
      </Area>,
    );

    const notice = page.getByRole('alert');
    await expect
      .element(notice)
      .toHaveTextContent('W1 didn’t start: no promptW2 didn’t start');
    expect(padding(notice.element())).toEqual([12, 14, 0, 14]);
    expect(padding(byText('Columns').parentElement!)).toEqual([12, 14, 14, 14]);
  });

  it('fills the page with its columns', async () => {
    await render(
      <Area height={600}>
        <BoardLayout>
          <div>Columns</div>
        </BoardLayout>
      </Area>,
    );

    expect(box(byText('Columns').parentElement!).height).toBe(600);
  });
});

describe('CanvasLayout', () => {
  function Editor(props: {notice?: string; side?: boolean}) {
    return (
      <Area width={1152} height={600}>
        <CanvasLayout
          label="Canvas"
          topLeft={<p>Actions</p>}
          hint={<p>Drag from a handle</p>}
          notice={props.notice}
          bottomRight={<p>Zoom</p>}
          side={props.side && <aside aria-label="Todo">Fields</aside>}
        >
          <div>Columns</div>
        </CanvasLayout>
      </Area>
    );
  }

  it('floats its controls in the canvas’s corners', async () => {
    await render(<Editor />);

    const canvas = box(page.getByRole('region', {name: 'Canvas'}).element());
    const actions = box(byText('Actions'));
    const hint = box(byText('Drag from a handle'));
    const zoom = box(byText('Zoom'));
    expect([actions.left - canvas.left, actions.top - canvas.top]).toEqual([
      16, 16,
    ]);
    expect([hint.left - canvas.left, canvas.bottom - hint.bottom]).toEqual([
      20, 24,
    ]);
    expect([canvas.right - zoom.right, canvas.bottom - zoom.bottom]).toEqual([
      16, 16,
    ]);
    expect(canvas.width).toBe(1152);
    expect(canvas.height).toBe(600);
  });

  it('shows what the screen couldn’t do in the hint’s place', async () => {
    await render(<Editor notice="Columns need a name" />);

    const notice = page.getByRole('alert');
    await expect.element(notice).toHaveTextContent('Columns need a name');
    await expect
      .element(page.getByText('Drag from a handle'))
      .not.toBeInTheDocument();
    const canvas = box(page.getByRole('region', {name: 'Canvas'}).element());
    expect(box(notice.element()).left - canvas.left).toBe(20);
  });

  it('puts its side panel beside the canvas, 340 wide behind a divider', async () => {
    await render(<Editor side />);

    const side = page
      .getByRole('complementary', {name: 'Todo'})
      .element().parentElement!;
    const style = styleOf(side);
    expect(box(side).width).toBe(340);
    expect(padding(side)).toEqual([20, 20, 20, 20]);
    expect(style.borderLeftWidth).toBe('1px');
    expect(
      box(page.getByRole('region', {name: 'Canvas'}).element()).width,
    ).toBe(1152 - 340);
  });
});

describe('CenteredLayout', () => {
  it('centres its parts across, 218 down the page and 12 apart, over its backdrop', async () => {
    await render(
      <Area width={1380} height={864}>
        <CenteredLayout
          labelledBy="welcome"
          backdrop={<canvas data-testid="backdrop" />}
        >
          <h1 id="welcome">Add your first project</h1>
          <p>Point tukod at a git repo.</p>
        </CenteredLayout>
      </Area>,
    );

    const welcome = page.getByRole('region', {name: 'Add your first project'});
    await expect.element(welcome).toBeVisible();
    // It rises in; once it has, its parts sit where the design puts them.
    await expect
      .poll(() => box(byText('Add your first project')).top - box(area()).top)
      .toBe(218);
    const title = box(byText('Add your first project'));
    const text = box(byText('Point tukod at a git repo.'));
    expect(text.top - title.bottom).toBe(12);
    const middle = box(area()).left + 1380 / 2;
    expect(title.left + title.width / 2).toBeCloseTo(middle, 0);
    expect(text.left + text.width / 2).toBeCloseTo(middle, 0);
    // The backdrop fills the page behind it, and takes no room from it.
    const behind = page.getByTestId('backdrop').element().parentElement!;
    expect([box(behind).width, box(behind).height]).toEqual([1380, 864]);
    expect(styleOf(behind).position).toBe('absolute');
    expect(
      behind.compareDocumentPosition(welcome.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
