import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ChatScroll} from './ChatScroll';

describe('ChatScroll', () => {
  function Growing() {
    const [count, setCount] = useState(30);
    return (
      <div className="flex h-300 flex-col">
        <button type="button" onClick={() => setCount(count + 10)}>
          More
        </button>
        <ChatScroll label="Chat 3">
          {Array.from({length: count}, (_, at) => (
            <p key={at} className="h-20">
              Line {at + 1}
            </p>
          ))}
        </ChatScroll>
      </div>
    );
  }
  const log = () => page.getByRole('log', {name: 'Chat 3'}).element();
  const atBottom = () => {
    const el = log();
    return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
  };

  it('starts at the newest and follows new ones while at the bottom', async () => {
    await render(<Growing />);

    await expect.poll(atBottom).toBe(true);
    await page.getByRole('button', {name: 'More'}).click();
    await expect.poll(atBottom).toBe(true);
    expect(page.getByRole('button', {name: 'Latest'}).elements()).toEqual([]);
  });

  it('stays put when scrolled up, and goes back to the latest', async () => {
    await render(<Growing />);
    await expect.poll(atBottom).toBe(true);

    log().scrollTop = 0;
    log().dispatchEvent(new Event('scroll'));
    const latest = page.getByRole('button', {name: 'Latest'});
    await expect.element(latest).toBeVisible();
    await page.getByRole('button', {name: 'More'}).click();
    expect(log().scrollTop).toBe(0);
    await latest.click();

    await expect.poll(atBottom).toBe(true);
  });
});
