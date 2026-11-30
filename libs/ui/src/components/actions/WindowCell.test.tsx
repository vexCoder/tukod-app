import {MessageSquare, Play, X} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {WindowCell, WindowToggle} from './WindowCell';

const FAILED = '#e5534b';
// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

describe('WindowCell', () => {
  it('is a 46 × 48 button named by what it does', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <WindowCell icon={Play} label="Start" tone="accent" onClick={onClick} />,
    );
    const start = page.getByRole('button', {name: 'Start'});

    await start.click();

    expect(onClick).toHaveBeenCalledOnce();
    const style = styleOf(start.element());
    expect([style.width, style.height]).toEqual(['46px', '48px']);
    expect(style.color).toBe(rgb(ACCENT));
  });

  it('turns red while hovered when it closes the window', async () => {
    await render(<WindowCell icon={X} label="Close" tone="close" />);
    const close = page.getByRole('button', {name: 'Close'});

    await close.hover();

    await expect
      .poll(() => styleOf(close.element()).backgroundColor)
      .toBe(rgb(FAILED));
  });
});

describe('WindowToggle', () => {
  function Chat({onChange}: {onChange: (open: boolean) => void}) {
    const [open, setOpen] = useState(false);
    return (
      <WindowToggle
        icon={MessageSquare}
        label="Chat"
        pressed={open}
        onPressedChange={next => {
          setOpen(next);
          onChange(next);
        }}
      />
    );
  }

  it('stays pressed while what it shows is open, its name unchanged', async () => {
    const onChange = vi.fn<(open: boolean) => void>();
    await render(<Chat onChange={onChange} />);
    const chat = page.getByRole('button', {name: 'Chat'});

    await expect.element(chat).toHaveAttribute('aria-pressed', 'false');
    await chat.click();
    await expect.element(chat).toHaveAttribute('aria-pressed', 'true');
    await chat.click();

    expect(onChange.mock.calls).toEqual([[true], [false]]);
    await expect.element(chat).toHaveAttribute('aria-pressed', 'false');
  });
});
