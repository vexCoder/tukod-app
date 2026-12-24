import {Play, SquareTerminal} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ChatEvent, PermissionPrompt} from './ChatEvent';
import {Message} from './Message';
import {Thread, ThreadRow} from './Thread';
import {CallFold, CallLine} from './ToolCalls';

const box = (of: Element) => of.getBoundingClientRect();
const rows = () => [...document.querySelectorAll('[data-row]')];
/** The middle of what stands on the line in a row: its icon or avatar. */
const middles = () =>
  rows().map(row => {
    const mark = row.querySelector('[role=img].rounded-full, svg')!;
    const {top, height, left, width} = box(mark);
    return {y: top + height / 2, x: left + width / 2};
  });

describe('Thread', () => {
  it('joins every row by one unbroken line, from the first one’s icon to the last one’s', async () => {
    await render(
      <div className="w-dock">
        <Thread>
          <ThreadRow id="a" kind="line">
            <ChatEvent icon={Play}>Build started</ChatEvent>
          </ThreadRow>
          <ThreadRow id="b" kind="card">
            <Message kind="you" author="You">
              Is it kept?
            </Message>
          </ThreadRow>
          <ThreadRow id="c" kind="card">
            <PermissionPrompt
              command="pnpm db:migrate"
              onAllow={() => {}}
              onReject={() => {}}
            />
          </ThreadRow>
          <ThreadRow id="d" kind="line">
            <ChatEvent icon={Play}>Build started</ChatEvent>
          </ThreadRow>
        </Thread>
      </div>,
    );

    const pieces = [...document.querySelectorAll('[data-rail]')]
      .filter(piece => getComputedStyle(piece).display !== 'none')
      .map(box);
    // A card slides in first.
    await expect.poll(() => middles()[1]!.y).toBe(pieces[1]!.bottom);
    const marks = middles();
    expect(pieces).toHaveLength(6);
    expect(pieces[0]!.top).toBe(marks[0]!.y);
    expect(pieces.at(-1)!.bottom).toBe(marks.at(-1)!.y);
    pieces.slice(1).forEach((piece, at) => {
      expect(piece.top).toBe(pieces[at]!.bottom);
    });
    // Every icon and avatar stands on it.
    for (const {x} of marks)
      expect(Math.abs(x - pieces[0]!.left)).toBeLessThan(1);
  });

  it('has no line with only one row', async () => {
    await render(
      <Thread>
        <ThreadRow id="a" kind="line">
          <ChatEvent icon={Play}>Build started</ChatEvent>
        </ThreadRow>
      </Thread>,
    );

    expect(
      [...document.querySelectorAll('[data-rail]')].map(
        piece => getComputedStyle(piece).display,
      ),
    ).toEqual(['none', 'none']);
  });

  it('has the spinner of what runs on the line, and a check after what is done', async () => {
    await render(
      <Thread>
        <ThreadRow id="a" kind="line">
          <CallFold summary="Running 3 commands" running doing="Look">
            x
          </CallFold>
        </ThreadRow>
        <ThreadRow id="b" kind="line">
          <CallLine icon={SquareTerminal} status="running" says="Wait" />
        </ThreadRow>
        <ThreadRow id="c" kind="line">
          <CallFold summary="Ran 3 commands" running={false}>
            x
          </CallFold>
        </ThreadRow>
      </Thread>,
    );

    const [fold, call, done] = rows();
    for (const row of [fold!, call!]) {
      const spinners = row.querySelectorAll('[aria-label=running]');
      expect(spinners).toHaveLength(1);
      expect(row.querySelector('svg')).toBe(spinners[0]);
    }
    expect(fold!.textContent).toBe('Running 3 commands· Look');
    expect(done!.querySelectorAll('[aria-label=done]')).toHaveLength(1);
    await expect.element(page.getByText('Ran 3 commands')).toBeVisible();
  });
});
