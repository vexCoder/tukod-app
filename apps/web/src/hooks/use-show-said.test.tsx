import {useRef, useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {useAsks} from '@/stores/asks';
import {useShowSaid} from './use-show-said';

/** A chat's log, with one line far down that shows once its log is read. */
function Log({before}: {before?: (id: string) => void}) {
  const drawn = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState(false);
  useShowSaid('chat', drawn, before);
  return (
    <>
      <button onClick={() => setRead(true)}>Read</button>
      <div ref={drawn} className="h-100 overflow-y-auto">
        <div className="h-[2000px]">Before</div>
        {read && <p data-part="said">Keep people signed in</p>}
        <div className="h-[2000px]">After</div>
      </div>
    </>
  );
}

const read = () => page.getByRole('button', {name: 'Read'});
const line = () => page.getByText('Keep people signed in');
const marked = () =>
  [...(CSS.highlights.get('search') ?? [])].map(range =>
    (range as Range).toString(),
  );
const ask = (text?: string) =>
  useAsks.getState().ask({
    what: 'show-said',
    of: 'chat',
    id: 'said',
    ...(text !== undefined && {text}),
  });

describe('useShowSaid', () => {
  it('brings it into view once it is drawn, its words marked until a key', async () => {
    const before = vi.fn<(id: string) => void>();
    await render(<Log before={before} />);
    ask('sign peo');
    await expect.poll(() => before.mock.calls).toEqual([['said']]);

    // Not a press, which would take the marks away.
    (read().element() as HTMLElement).click();

    await expect.element(line()).toBeInViewport();
    await expect.poll(marked).toEqual(['sign', 'peo']);
    await userEvent.keyboard('{Shift}');
    await expect.poll(marked).toEqual([]);
  });

  it('brings it into view with no words to mark', async () => {
    await render(<Log />);
    await read().click();

    ask();

    await expect.element(line()).toBeInViewport();
    expect(marked()).toEqual([]);
  });
});
