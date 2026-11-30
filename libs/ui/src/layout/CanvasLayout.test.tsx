import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, box, byText, padding} from '../test-layout';
import {styleOf} from '../test-utils';
import {CanvasLayout} from './CanvasLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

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
