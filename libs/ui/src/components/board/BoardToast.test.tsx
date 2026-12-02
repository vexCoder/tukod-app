import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {BoardToast, type BoardToastValue} from './BoardToast';

const REFUSED: BoardToastValue = {
  id: 'r1',
  text: 'W4 can’t move to In progress: it takes 3 items at a time.',
  note: 'refused by Default',
};

/** A toast that goes once its time is up, as the board drops it. */
function Shown({
  toast,
  duration,
  onClose,
}: {
  toast: BoardToastValue;
  duration?: number;
  onClose?: () => void;
}) {
  const [shown, setShown] = useState<BoardToastValue | null>(toast);
  return (
    <>
      <button type="button" onClick={() => setShown({...toast, id: 'r2'})}>
        Again
      </button>
      <BoardToast
        toast={shown}
        duration={duration}
        onClose={() => {
          onClose?.();
          setShown(null);
        }}
      />
    </>
  );
}

describe('BoardToast', () => {
  it('says what was refused and who refused it, on a raised box with a faint edge', async () => {
    await render(<Shown toast={REFUSED} />);

    const toast = page.getByRole('status');
    await expect
      .element(toast)
      .toHaveTextContent(
        'W4 can’t move to In progress: it takes 3 items at a time.refused by Default',
      );
    const style = styleOf(toast.element());
    expect(style.backgroundColor).toBe(rgb('#0d0d0f'));
    expect(style.borderTopColor).toBe(rgb('#1e1f23'));
    expect([style.paddingTop, style.paddingLeft]).toEqual(['8px', '12px']);
  });

  it('goes once its time is up', async () => {
    const onClose = vi.fn<() => void>();
    await render(<Shown toast={REFUSED} duration={300} onClose={onClose} />);

    await expect.element(page.getByRole('status')).toBeVisible();
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    await expect.element(page.getByRole('status')).not.toBeInTheDocument();
  });

  it('takes 4s by default', async () => {
    vi.useFakeTimers();
    const onClose = vi.fn<() => void>();
    try {
      await render(<BoardToast toast={REFUSED} onClose={onClose} />);
      vi.advanceTimersByTime(3999);
      expect(onClose).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts its time again for a new one', async () => {
    const onClose = vi.fn<() => void>();
    await render(<Shown toast={REFUSED} duration={400} onClose={onClose} />);

    await new Promise(resolve => setTimeout(resolve, 250));
    await page.getByRole('button', {name: 'Again'}).click();
    await new Promise(resolve => setTimeout(resolve, 250));

    expect(onClose).not.toHaveBeenCalled();
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
  });
});
