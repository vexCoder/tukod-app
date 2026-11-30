import {createMemoryHistory} from '@tanstack/react-router';
import {render} from 'vitest-browser-react';
import {App} from '@/app/App';
import {createApi} from '@/lib/api';
import {FakeBackend} from './fake-backend';
import {fakeLink} from './fake-link';

/**
 * The whole app at `path`, over a backend in memory that `setup` fills
 * first. The screens, routes and query cache are the real ones.
 */
export async function renderApp(
  path: string,
  setup?: (backend: FakeBackend) => void,
) {
  const backend = new FakeBackend();
  setup?.(backend);
  const history = createMemoryHistory({initialEntries: [path]});
  const screen = await render(
    <App api={createApi(fakeLink(backend.api))} history={history} />,
  );
  return {backend, history, screen};
}

/**
 * The whole app at the path `setup` gives, once `setup` has filled the
 * backend, through its API where it likes. Its calls aren't in `calls`.
 */
export async function renderAppAfter(
  setup: (backend: FakeBackend) => Promise<string>,
) {
  const backend = new FakeBackend();
  const path = await setup(backend);
  backend.calls.splice(0);
  const history = createMemoryHistory({initialEntries: [path]});
  const screen = await render(
    <App api={createApi(fakeLink(backend.api))} history={history} />,
  );
  return {backend, history, screen};
}

/** A backend with one project, `linkhq`, from its repo, and its id. */
export function withProject(
  backend: FakeBackend,
  name = 'linkhq',
): {projectId: string} {
  backend.addRepo(`W:\\work\\${name}`);
  const project = backend.addProject({name, path: `W:\\work\\${name}`});
  return {projectId: project.id};
}
