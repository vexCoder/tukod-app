import {SearchBar} from '@tukod/ui';
import {useRef} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {SearchPart} from '@/utils/search/matches';
import {useSearch} from './use-search';

const OLD: SearchPart = {id: 'old', text: 'an old token', inside: ['fold']};
const NEW: SearchPart = {id: 'new', text: 'a new token', inside: []};

/** The parts, each drawn unless something must open to see it and isn't held. */
function Searched({
  parts,
  newest,
}: {
  parts: SearchPart[];
  newest: 'first' | 'last';
}) {
  const drawn = useRef<HTMLDivElement>(null);
  const {open, held} = useSearch({
    area: () => drawn.current,
    drawn,
    partsOf: () => parts,
    newest,
  });
  return (
    <>
      {open && <SearchBar label="Search" {...open.bar} />}
      <div ref={drawn}>
        {parts
          .filter(part => part.inside.every(id => held.has(id)))
          .map(part => (
            <p key={part.id} data-part={part.id}>
              {part.text}
            </p>
          ))}
      </div>
    </>
  );
}

const bar = () => page.getByRole('search');
const old = () => page.getByText('an old token');
const find = () => userEvent.keyboard('{Control>}f{/Control}token');

describe('useSearch', () => {
  it.each([
    {newest: 'first' as const, parts: [NEW, OLD], says: '1 of 2'},
    {newest: 'last' as const, parts: [OLD, NEW], says: '2 of 2'},
  ])('starts at the newest, when that is $newest', async ({says, ...at}) => {
    await render(<Searched {...at} />);

    await find();

    await expect.element(bar()).toHaveTextContent(says);
    expect(old().elements()).toEqual([]);
  });

  it('holds open what its match is in, only while it is on it', async () => {
    await render(<Searched newest="first" parts={[NEW, OLD]} />);
    await find();

    await userEvent.keyboard('{Enter}');
    await expect.element(old()).toBeVisible();

    await userEvent.keyboard('{Enter}');
    await expect.element(old()).not.toBeInTheDocument();
  });

  it('goes to the newest again when its match is gone', async () => {
    const screen = await render(<Searched newest="first" parts={[NEW, OLD]} />);
    await find();
    await userEvent.keyboard('{Enter}');
    await expect.element(bar()).toHaveTextContent('2 of 2');

    await screen.rerender(<Searched newest="first" parts={[NEW]} />);

    await expect.element(bar()).toHaveTextContent('1 of 1');
  });

  it('holds and marks nothing once closed', async () => {
    await render(<Searched newest="first" parts={[OLD]} />);
    await find();
    await expect.element(old()).toBeVisible();

    await userEvent.keyboard('{Escape}');

    await expect.element(old()).not.toBeInTheDocument();
    expect(CSS.highlights.get('search')?.size).toBe(0);
  });
});
