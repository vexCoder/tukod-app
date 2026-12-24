import type {KeyboardEvent} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {cancelOnEscape} from './escape';

/** A key press as React hands it on, its native event shared with whoever else hears it. */
function press(key: string, {handled = false} = {}) {
  const native = {defaultPrevented: handled};
  const event = {
    key,
    defaultPrevented: handled,
    nativeEvent: native,
  } as unknown as KeyboardEvent;
  return {event, native};
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('cancelOnEscape', () => {
  it('gives up the editor on Esc, once the press has gone by', () => {
    const onCancel = vi.fn<() => void>();
    const {event} = press('Escape');

    cancelOnEscape(onCancel)(event);

    expect(onCancel).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('leaves the editor open when one of its popups takes the Esc after it', () => {
    const onCancel = vi.fn<() => void>();
    const {event, native} = press('Escape');

    cancelOnEscape(onCancel)(event);
    // The label list closes on the same press, after the editor heard it.
    native.defaultPrevented = true;
    vi.runAllTimers();

    expect(onCancel).not.toHaveBeenCalled();
  });

  it('leaves the editor open when the Esc was taken before it', () => {
    const onCancel = vi.fn<() => void>();

    cancelOnEscape(onCancel)(press('Escape', {handled: true}).event);
    vi.runAllTimers();

    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ignores every other key', () => {
    const onCancel = vi.fn<() => void>();

    cancelOnEscape(onCancel)(press('Enter').event);
    cancelOnEscape(onCancel)(press('a').event);
    vi.runAllTimers();

    expect(onCancel).not.toHaveBeenCalled();
  });
});
