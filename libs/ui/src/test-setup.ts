// What every component test runs with: the styles the app gets, UI SDK in
// strict mode, which throws on parts used outside their component, and the
// pointer away from where the test renders.
import {beforeEach} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import './test.css';

// A click leaves the pointer where the next test renders, hovering it.
beforeEach(async () => {
  const html = document.documentElement;
  await userEvent.hover(page.elementLocator(html), {
    position: {x: html.clientWidth - 2, y: html.clientHeight - 2},
  });
});

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;
