// Runs before every component test: the app's styles, UI SDK's strict
// checks, and app-wide state as it is when the app starts.
import {beforeEach} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useAsks} from '@/stores/asks';
import {useChatDock} from '@/stores/chat-dock';
import {useDialogs} from '@/stores/dialogs';
import {usePlaces} from '@/stores/places';
import {useProjectEditor} from '@/stores/project-editor';
import {useRecents} from '@/stores/recents';
import {useTaskDeeds} from '@/stores/task-deeds';
import {useTaskEditor} from '@/stores/task-editor';
import {useTaskFilters} from '@/stores/task-filters';
import '@/app.css';

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

// Each store as it is made, before it loads what was saved. Test files run
// side by side and share localStorage, so what a store loaded when this file
// started may be another file's.
const initial = {
  asks: useAsks.getInitialState(),
  chatDock: useChatDock.getInitialState(),
  dialogs: useDialogs.getInitialState(),
  places: usePlaces.getInitialState(),
  projectEditor: useProjectEditor.getInitialState(),
  recents: useRecents.getInitialState(),
  taskDeeds: useTaskDeeds.getInitialState(),
  taskEditor: useTaskEditor.getInitialState(),
  taskFilters: useTaskFilters.getInitialState(),
};

beforeEach(async () => {
  localStorage.clear();
  useAsks.setState(initial.asks, true);
  useChatDock.setState(initial.chatDock, true);
  useDialogs.setState(initial.dialogs, true);
  usePlaces.setState(initial.places, true);
  useProjectEditor.setState(initial.projectEditor, true);
  useRecents.setState(initial.recents, true);
  useTaskDeeds.setState(initial.taskDeeds, true);
  useTaskEditor.setState(initial.taskEditor, true);
  useTaskFilters.setState(initial.taskFilters, true);
  // A click leaves the pointer where the next test renders, hovering it.
  const html = document.documentElement;
  await userEvent.hover(page.elementLocator(html), {
    position: {x: html.clientWidth - 2, y: html.clientHeight - 2},
  });
});
