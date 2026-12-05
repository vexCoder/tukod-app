import {describe, expect, it, vi} from 'vite-plus/test';
import {type LinkSource, sendLinksToBrowser} from './web-links';

/** A window's contents showing the app, as Electron's: it asks before it opens or goes anywhere. */
function setup(at = 'http://localhost:5173/') {
  let asked: Parameters<LinkSource['setWindowOpenHandler']>[0] = () => ({
    action: 'allow',
  });
  let going: (event: {
    url: string;
    preventDefault: () => void;
  }) => void = () => {};
  const contents = {
    getURL: () => at,
    setWindowOpenHandler: (handler: typeof asked) => {
      asked = handler;
    },
    on: (name: string, listener: typeof going) => {
      if (name === 'will-navigate') going = listener;
    },
  };
  const openInBrowser = vi.fn<(url: string) => void>();
  sendLinksToBrowser(contents as unknown as LinkSource, openInBrowser);
  return {
    openInBrowser,
    open: (url: string) => asked({url} as Parameters<typeof asked>[0]).action,
    /** Whether the window may go there. */
    go: (url: string) => {
      const preventDefault = vi.fn<() => void>();
      going({url, preventDefault});
      return preventDefault.mock.calls.length === 0;
    },
  };
}

describe('sendLinksToBrowser', () => {
  it('opens a web link in the browser, never in another window', () => {
    const {open, openInBrowser} = setup();

    expect(open('https://example.com/a')).toBe('deny');
    expect(open('http://example.com/b')).toBe('deny');

    expect(openInBrowser.mock.calls).toEqual([
      ['https://example.com/a'],
      ['http://example.com/b'],
    ]);
  });

  it('opens nothing else, like a file or a program', () => {
    const {open, go, openInBrowser} = setup();

    expect(open('file:///C:/Windows/System32/calc.exe')).toBe('deny');
    expect(open('ms-settings:privacy')).toBe('deny');
    expect(go('file:///C:/Windows/System32/calc.exe')).toBe(false);

    expect(openInBrowser).not.toHaveBeenCalled();
  });

  it('keeps the window on the app, sending a web link it would go to to the browser', () => {
    const {go, openInBrowser} = setup();

    expect(go('https://example.com/a')).toBe(false);

    expect(openInBrowser.mock.calls).toEqual([['https://example.com/a']]);
  });

  it('lets the app load again', () => {
    const {go, openInBrowser} = setup();

    expect(go('http://localhost:5173/')).toBe(true);

    expect(openInBrowser).not.toHaveBeenCalled();
  });
});
