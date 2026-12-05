import type {WebContents} from 'electron';

/** The parts of a window's contents that say where it goes. */
export type LinkSource = Pick<
  WebContents,
  'on' | 'setWindowOpenHandler' | 'getURL'
>;

const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);

/**
 * Opens the web links pressed in tukod's window in the person's own browser.
 * No link opens another window of tukod's, or takes its window off the app;
 * loading the app again, as while developing, still works.
 */
export function sendLinksToBrowser(
  contents: LinkSource,
  openInBrowser: (url: string) => unknown,
): void {
  contents.setWindowOpenHandler(({url}) => {
    if (isWeb(url)) openInBrowser(url);
    return {action: 'deny'};
  });
  contents.on('will-navigate', event => {
    const {url} = event;
    if (new URL(url).origin === new URL(contents.getURL()).origin) return;
    event.preventDefault();
    if (isWeb(url)) openInBrowser(url);
  });
}
