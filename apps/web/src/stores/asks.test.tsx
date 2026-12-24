import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {type Ask, useAsked, useAsks} from './asks';

function Facts({of, act}: {of: string; act: (ask: Ask) => void}) {
  useAsked('edit-fact', of, act);
  return null;
}

const EDIT: Ask = {what: 'edit-fact', of: 'p1', id: 'f1'};

beforeEach(() => useAsks.getState().answered());

describe('useAsked', () => {
  it('does what was asked before it showed, once', async () => {
    const act = vi.fn<(ask: Ask) => void>();
    useAsks.getState().ask(EDIT);

    const screen = await render(<Facts of="p1" act={act} />);
    await screen.rerender(<Facts of="p1" act={act} />);

    expect(act.mock.calls).toEqual([[EDIT]]);
    expect(useAsks.getState().asked).toBeNull();
  });

  it('does it again when asked again while it shows', async () => {
    const act = vi.fn<(ask: Ask) => void>();
    await render(<Facts of="p1" act={act} />);

    useAsks.getState().ask({...EDIT});
    await expect.poll(() => act.mock.calls.length).toBe(1);
    useAsks.getState().ask({...EDIT});

    await expect.poll(() => act.mock.calls.length).toBe(2);
  });

  it('leaves what is for another, or for something else', async () => {
    const act = vi.fn<(ask: Ask) => void>();
    await render(<Facts of="p2" act={act} />);

    useAsks.getState().ask(EDIT);
    await render(<Facts of="p3" act={act} />);
    expect(useAsks.getState().asked).toEqual(EDIT);
    useAsks.getState().ask({what: 'add-fact', of: 'p2'});
    await render(<Facts of="p4" act={act} />);

    expect(act).not.toHaveBeenCalled();
  });
});
