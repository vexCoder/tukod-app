import {useRef} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {useSidewaysScroll} from './use-sideways-scroll';

/** An area 400 by 300 around something of the given size, with a card in it. */
function Scrolled({
  width = 1000,
  height = 200,
  onCard,
  anywhere,
}: {
  width?: number;
  height?: number;
  onCard?: () => void;
  anywhere?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useSidewaysScroll(ref, {...(anywhere !== undefined && {anywhere})});
  return (
    <div
      ref={ref}
      data-testid="area"
      style={{width: 400, height: 300, overflow: 'auto'}}
    >
      <div style={{width, height, paddingTop: 100}}>
        <button type="button" onClick={onCard}>
          Card
        </button>
      </div>
    </div>
  );
}

const area = () => page.getByTestId('area').element() as HTMLElement;
const at = () => [area().scrollLeft, area().scrollTop];

/** Presses the mouse on `target` at `from`, moves it by `by`, and lets go. */
function drag(target: Element, by: [number, number]): void {
  const box = area().getBoundingClientRect();
  const from = {x: box.left + 300, y: box.top + 50};
  const fire = (type: string, x: number, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        pointerType: 'mouse',
        clientX: x,
        clientY: y,
      }),
    );
  fire('pointerdown', from.x, from.y);
  fire('pointermove', from.x + by[0], from.y + by[1]);
  fire('pointerup', from.x + by[0], from.y + by[1]);
}

describe('useSidewaysScroll', () => {
  it('scrolls sideways with the plain wheel while nothing scrolls up or down', async () => {
    await render(<Scrolled />);

    await userEvent.wheel(area(), {delta: {y: 120}});
    await expect.poll(at).toEqual([120, 0]);
    await userEvent.wheel(area(), {delta: {y: -50}});
    await expect.poll(at).toEqual([70, 0]);
  });

  it('leaves the wheel to go up and down while something is taller', async () => {
    await render(<Scrolled height={900} />);

    await userEvent.wheel(area(), {delta: {y: 120}});

    await expect.poll(at).toEqual([0, 120]);
  });

  it('takes the wheel over only when it can use it', async () => {
    const {rerender} = await render(<Scrolled />);
    const taken = (init: WheelEventInit) => {
      const event = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 40,
        ...init,
      });
      area().dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(taken({})).toBe(true);
    // At an end, what is around it scrolls on.
    area().scrollLeft = 0;
    expect(taken({deltaY: -40})).toBe(false);
    area().scrollLeft = 600;
    expect(taken({})).toBe(false);
    expect(taken({deltaY: -40})).toBe(true);
    // Sideways already, by Shift or a touchpad, and Ctrl's zoom: the browser's.
    expect(taken({shiftKey: true})).toBe(false);
    expect(taken({deltaX: 5})).toBe(false);
    expect(taken({ctrlKey: true})).toBe(false);
    await rerender(<Scrolled width={300} />);
    expect(taken({})).toBe(false);
  });

  it('pans by dragging an empty part, both ways, and stops when let go', async () => {
    await render(<Scrolled height={900} />);

    drag(area().firstElementChild!, [-150, -40]);
    expect(at()).toEqual([150, 40]);
    expect(area().dataset.pulling).toBeUndefined();
    window.dispatchEvent(
      new PointerEvent('pointermove', {clientX: 0, clientY: 0}),
    );
    expect(at()).toEqual([150, 40]);
  });

  it('leaves a press on a card to the card, and a small move a click', async () => {
    const onCard = vi.fn<() => void>();
    await render(<Scrolled onCard={onCard} />);
    const card = page.getByRole('button', {name: 'Card'});

    drag(card.element(), [-150, 0]);
    drag(area().firstElementChild!, [-2, 0]);

    expect(at()).toEqual([0, 0]);
    await card.click();
    expect(onCard).toHaveBeenCalledOnce();
  });

  it('pulls by a card too when asked to, without clicking it, though a press that stays put does', async () => {
    const onCard = vi.fn<() => void>();
    const {rerender} = await render(<Scrolled anywhere onCard={onCard} />);
    const card = page.getByRole('button', {name: 'Card'}).element();

    drag(card, [-150, 0]);
    // As the browser does when it is let go over what was pressed.
    (card as HTMLElement).click();
    expect(at()).toEqual([150, 0]);
    expect(onCard).not.toHaveBeenCalled();

    await new Promise(done => setTimeout(done, 20));
    drag(card, [-2, 0]);
    (card as HTMLElement).click();
    expect(at()).toEqual([150, 0]);
    expect(onCard).toHaveBeenCalledOnce();

    // With nowhere to go there is no pull, so an unsteady click counts.
    await rerender(<Scrolled anywhere width={300} onCard={onCard} />);
    drag(card, [-20, 0]);
    (card as HTMLElement).click();
    expect(onCard).toHaveBeenCalledTimes(2);
  });
});
