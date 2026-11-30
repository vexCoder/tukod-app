import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useSessionFeeds} from './use-session-feeds';

/** What a board does with the hook: listens to the sessions given, and shows each feed's status. */
function Feeds({sessionIds}: {sessionIds: string[]}) {
  const [ids, setIds] = useState(sessionIds);
  const {feeds, listeners} = useSessionFeeds(ids);
  return (
    <>
      {listeners}
      <ul aria-label="Feeds">
        {Object.entries(feeds)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([id, feed]) => (
            <li
              key={id}
            >{`${id}: ${feed.status}, ${feed.events.length} events`}</li>
          ))}
      </ul>
      <button type="button" onClick={() => setIds(ids.slice(1))}>
        Drop the first
      </button>
      <button type="button" onClick={() => setIds([])}>
        Drop all
      </button>
    </>
  );
}

/** Two of linkhq's chats, the second working with one event logged. */
async function mountFeeds() {
  let ids: string[] = [];
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const {projectId} = withProject(backend);
    const one = await backend.api.sessions.createProjectSession({projectId});
    const two = await backend.api.sessions.createProjectSession({projectId});
    ids = [one.id, two.id];
    backend.agentDoes(two.id, {type: 'message', text: 'On it.'});
    await Promise.resolve();
    backend.setStatus(two.id, 'working');
    return <Feeds sessionIds={ids} />;
  });
  return {...mounted, ids};
}

const shown = () =>
  page
    .getByRole('list', {name: 'Feeds'})
    .getByRole('listitem')
    .elements()
    .map(item => item.textContent);

const byId = (a: string, b: string) => a.localeCompare(b);

const watched = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'sessions.watchEvents')
    .map(c => (c.input as {sessionId: string}).sessionId);

describe('useSessionFeeds', () => {
  it('keeps each session’s stream by its id', async () => {
    const {backend, ids} = await mountFeeds();
    const [one, two] = ids;

    await expect
      .poll(shown)
      .toEqual([`${one}: idle, 0 events`, `${two}: working, 1 events`]);
    expect(watched(backend).sort(byId)).toEqual([one!, two!].sort(byId));
  });

  it('keeps each stream current as its session goes on', async () => {
    const {backend, ids} = await mountFeeds();
    const [one, two] = ids;
    await expect.poll(shown).toHaveLength(2);

    backend.setStatus(one!, 'waiting');

    await expect
      .poll(shown)
      .toEqual([`${one}: waiting, 0 events`, `${two}: working, 1 events`]);
  });

  it('drops a session that goes, leaving the others’ streams be', async () => {
    const {backend, ids} = await mountFeeds();
    const [one, two] = ids;
    await expect.poll(shown).toHaveLength(2);

    await page.getByRole('button', {name: 'Drop the first'}).click();

    await expect.poll(shown).toEqual([`${two}: working, 1 events`]);
    expect(watched(backend).sort(byId)).toEqual([one!, two!].sort(byId));
    backend.setStatus(one!, 'waiting');
    backend.setStatus(two!, 'idle');
    await expect.poll(shown).toEqual([`${two}: idle, 1 events`]);
  });

  it('has no feeds once it listens to no session', async () => {
    await mountFeeds();
    await expect.poll(shown).toHaveLength(2);

    await page.getByRole('button', {name: 'Drop all'}).click();

    await expect.poll(shown).toEqual([]);
  });
});
