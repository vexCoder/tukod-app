import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {SlideIn, SlideList} from './SlideList';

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
