import {describe, expect, it, vi} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import type {Chat} from '@/lib/api';
import {type ChatSettings, useChatDock} from '@/stores/chat-dock';
import type {ChatChanges} from '../api/chats';
import {changesTo, useCarriedSettings} from './use-carried-settings';

const AUTO: ChatSettings = {
  agent: 'claude-code',
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
};
const PICKED: ChatSettings = {...AUTO, model: 'opus', autoCompact: 'off'};

/** The dock's part: a chat shown on its settings, started or not. */
function Shown({
  id,
  settings,
  started = false,
  change,
}: {
  id: string;
  settings: ChatSettings;
  started?: boolean;
  change: (changes: ChatChanges) => void;
}) {
  useCarriedSettings({id, ...settings} as Chat, started, change);
  return null;
}

const last = () => useChatDock.getState().last;

describe('changesTo', () => {
  it('says only what differs, going back to none too, and nothing when all is the same', () => {
    expect(changesTo(PICKED, {...AUTO, effort: 'high'})).toEqual({
      model: 'opus',
      effort: null,
      autoCompact: 'off',
    });
    expect(changesTo({...AUTO, agent: 'antigravity'}, AUTO)).toEqual({
      agent: 'antigravity',
    });
    expect(changesTo(PICKED, {...PICKED})).toBeNull();
  });
});

describe('useCarriedSettings', () => {
  it('leaves the first chat shown as it is, and keeps what it runs on as it changes', async () => {
    const change = vi.fn<(changes: ChatChanges) => void>();
    const screen = await render(
      <Shown id="a" settings={AUTO} change={change} />,
    );
    expect(last()).toEqual({chatId: 'a', settings: AUTO});

    await screen.rerender(<Shown id="a" settings={PICKED} change={change} />);

    expect(last()).toEqual({chatId: 'a', settings: PICKED});
    expect(change).not.toHaveBeenCalled();
  });

  it('gives an empty chat what the one before it ran on, once, then lets it change', async () => {
    const change = vi.fn<(changes: ChatChanges) => void>();
    const screen = await render(
      <Shown id="a" settings={PICKED} change={change} />,
    );

    await screen.rerender(<Shown id="b" settings={AUTO} change={change} />);
    await screen.rerender(<Shown id="b" settings={PICKED} change={change} />);
    const own = {...PICKED, model: 'sonnet'};
    await screen.rerender(<Shown id="b" settings={own} change={change} />);

    expect(change.mock.calls).toEqual([[{model: 'opus', autoCompact: 'off'}]]);
    expect(last()).toEqual({chatId: 'b', settings: own});
  });

  it('leaves one that has started on its own, which the next empty one takes', async () => {
    const change = vi.fn<(changes: ChatChanges) => void>();
    const screen = await render(
      <Shown id="a" settings={PICKED} change={change} />,
    );

    await screen.rerender(
      <Shown id="b" settings={AUTO} started change={change} />,
    );
    expect(change).not.toHaveBeenCalled();
    expect(last()).toEqual({chatId: 'b', settings: AUTO});
    await screen.rerender(<Shown id="c" settings={PICKED} change={change} />);

    expect(change.mock.calls).toEqual([[{model: null, autoCompact: null}]]);
  });
});
