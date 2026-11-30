// Runs before every component test: the app's styles, UI SDK's strict
// checks, and app-wide state as it is when the app starts.
import {beforeEach} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useChatDock} from '@/stores/chat-dock';
import {useDialogs} from '@/stores/dialogs';
import {usePlaces} from '@/stores/places';
import '@/app.css';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

const initial = {
  chatDock: useChatDock.getState(),
  dialogs: useDialogs.getState(),
  places: usePlaces.getState(),
};

beforeEach(async () => {
  localStorage.clear();
  useChatDock.setState(initial.chatDock, true);
  useDialogs.setState(initial.dialogs, true);
  usePlaces.setState(initial.places, true);
  // A click leaves the pointer where the next test renders, hovering it.
  const html = document.documentElement;
  await userEvent.hover(page.elementLocator(html), {
    position: {x: html.clientWidth - 2, y: html.clientHeight - 2},
  });
});
