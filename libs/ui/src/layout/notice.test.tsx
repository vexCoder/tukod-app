import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../test-utils';
import {NoticeLines, noticeLines} from './notice';

// The design's text/failed.
const FAILED = '#e5534b';

describe('noticeLines', () => {
  it('makes one line of a single message, and keeps several as they are', () => {
    expect(noticeLines('The label is in use')).toEqual(['The label is in use']);
    expect(noticeLines(['W1 didn’t start', 'W2 didn’t start'])).toEqual([
      'W1 didn’t start',
      'W2 didn’t start',
    ]);
  });

  it('has no lines while all is well', () => {
    expect(noticeLines(null)).toEqual([]);
    expect(noticeLines(undefined)).toEqual([]);
    expect(noticeLines(false)).toEqual([]);
    expect(noticeLines('')).toEqual([]);
    expect(noticeLines([])).toEqual([]);
  });
});

describe('NoticeLines', () => {
  it('shows each message on its own line, in the failed colour, read out', async () => {
    await render(
      <NoticeLines
        notice={['W1 didn’t start: no prompt', 'W2 didn’t start']}
      />,
    );

    const notice = page.getByRole('alert');
    await expect
      .element(notice)
      .toHaveTextContent('W1 didn’t start: no promptW2 didn’t start');
    const lines = [...notice.element().querySelectorAll('p')];
    expect(lines.map(line => line.textContent)).toEqual([
      'W1 didn’t start: no prompt',
      'W2 didn’t start',
    ]);
    expect(lines.every(line => sameColor(styleOf(line).color, FAILED))).toBe(
      true,
    );
  });

  it('shows nothing while all is well', async () => {
    const screen = await render(
      <div data-testid="screen">
        <NoticeLines notice={null} />
      </div>,
    );

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('screen').element().childElementCount).toBe(0);
  });
});
