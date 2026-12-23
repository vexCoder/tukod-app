import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {SearchBar} from './SearchBar';

async function open(of: number) {
  const calls = {
    onNext: vi.fn<() => void>(),
    onBack: vi.fn<() => void>(),
    onClose: vi.fn<() => void>(),
  };
  function Bar() {
    const [words, setWords] = useState('');
    return (
      <SearchBar
        label="Search the activity"
        words={words}
        onWordsChange={setWords}
        at={of === 0 ? 0 : 2}
        of={of}
        {...calls}
      />
    );
  }
  await render(<Bar />);
  return calls;
}

const words = () => page.getByRole('textbox', {name: 'Search the activity'});
const bar = () => page.getByRole('search');

describe('SearchBar', () => {
  it('says which match it is on once there are words', async () => {
    await open(7);
    expect(bar().element().textContent).toBe('');

    await words().fill('token');

    await expect.element(bar()).toHaveTextContent('2 of 7');
  });

  it('says there are none', async () => {
    await open(0);

    await words().fill('token');

    await expect.element(bar()).toHaveTextContent('No matches');
  });

  it('goes on with Enter, back with Shift+Enter, and closes with Esc', async () => {
    const calls = await open(7);
    await words().click();

    await userEvent.keyboard('{Enter}{Enter}{Shift>}{Enter}{/Shift}{Escape}');

    expect(calls.onNext).toHaveBeenCalledTimes(2);
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    expect(calls.onClose).toHaveBeenCalledTimes(1);
  });

  it('does the same from its buttons, each saying what it does', async () => {
    const calls = await open(7);

    await page.getByRole('button', {name: 'Next'}).click();
    await page.getByRole('button', {name: 'Back'}).click();
    await page.getByRole('button', {name: 'Close search'}).click();

    expect(calls.onNext).toHaveBeenCalledTimes(1);
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    expect(calls.onClose).toHaveBeenCalledTimes(1);
    await expect
      .element(page.getByRole('button', {name: 'Next'}))
      .toHaveAttribute('title', 'Next (Enter)');
  });
});
