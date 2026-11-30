import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {SettingsScreen} from './SettingsScreen';

const turns = () => page.getByRole('region', {name: 'Turns'});
const stopAll = () => turns().getByRole('button', {name: 'Stop all turns'});
const stops = (backend: FakeBackend) =>
  backend.calls.filter(call => call.path === 'sessions.stopAllSessions');

/** Settings, over a backend whose next stopping of every turn is refused with `refusal`. */
async function openSettings(refusal?: string) {
  const mounted = await renderComponent(backend => {
    if (refusal !== undefined) {
      const stop = backend.api.sessions.stopAllSessions;
      let refused = false;
      backend.api.sessions.stopAllSessions = async input => {
        if (refused) return stop(input);
        refused = true;
        backend.calls.push({path: 'sessions.stopAllSessions', input});
        throw new Error(refusal);
      };
    }
    return <SettingsScreen />;
  });
  await expect.element(stopAll()).toBeVisible();
  return mounted;
}

describe('SettingsScreen', () => {
  it('names itself in the window bar', async () => {
    await openSettings();

    await expect
      .element(
        page
          .getByRole('banner', {name: 'Window bar'})
          .getByRole('heading', {level: 1}),
      )
      .toHaveTextContent('Settings');
  });

  it('stops every turn once for each press, asking nothing else', async () => {
    const {backend} = await openSettings();

    await stopAll().click();
    await expect.poll(() => stops(backend)).toHaveLength(1);
    await stopAll().click();

    await expect.poll(() => stops(backend)).toHaveLength(2);
    expect(
      backend.calls.filter(call => call.path !== 'workflows.listWorkflows'),
    ).toEqual([
      {path: 'sessions.stopAllSessions', input: undefined},
      {path: 'sessions.stopAllSessions', input: undefined},
    ]);
    expect(turns().getByRole('alert').elements()).toEqual([]);
  });

  it('says why stopping was refused, until it is pressed again and works', async () => {
    const {backend} = await openSettings('Claude Code isn’t answering.');

    await stopAll().click();
    await expect
      .element(turns().getByRole('alert'))
      .toHaveTextContent('Claude Code isn’t answering.');
    await stopAll().click();

    await expect.poll(() => stops(backend)).toHaveLength(2);
    await expect.element(turns().getByRole('alert')).not.toBeInTheDocument();
  });
});
