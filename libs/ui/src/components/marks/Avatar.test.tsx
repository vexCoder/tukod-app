import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Avatar} from './Avatar';

// The design's colours (design/tukod.figcraft, Design system › Colours).
const HUE = {
  gray: '#8a8b91',
  red: '#e5534b',
  orange: '#e5734f',
  amber: '#e4b64b',
  green: '#4cb782',
  teal: '#2ba8a8',
  blue: '#4c8df6',
  indigo: '#6b76db',
  purple: '#a784e0',
  pink: '#d9579b',
};

const CONTROL = '#1a1b1e';

describe('Avatar', () => {
  it('is a round 26px image named for who it is, the accent only for you', async () => {
    await render(
      <div>
        <Avatar kind="you" label="You" />
        <Avatar kind="agent" label="Claude Code" />
        <Avatar kind="board" label="The board" />
      </div>,
    );

    const you = styleOf(page.getByRole('img', {name: 'You'}).element());
    // Yours is the accent, Mono (design/tukod.figcraft, DS — Theme).
    expect(you.backgroundColor).toBe(rgb('#e6e6e8'));
    expect([you.width, you.height, you.borderRadius]).toEqual([
      '26px',
      '26px',
      '9999px',
    ]);
    for (const name of ['Claude Code', 'The board']) {
      const other = page.getByRole('img', {name}).element();
      expect(styleOf(other).backgroundColor).toBe(rgb(CONTROL));
    }
  });

  it('marks another agent in purple', async () => {
    await render(<Avatar kind="other" label="Claude Code on W1" />);

    const avatar = page.getByRole('img', {name: 'Claude Code on W1'});
    expect(styleOf(avatar.element()).color).toBe(rgb(HUE.purple));
  });

  it('is the coding agent’s logo when it is told which, never for you or the board', async () => {
    const {container} = await render(
      <div>
        <Avatar kind="agent" label="Claude Code" agent="claude-code" />
        <Avatar kind="other" label="Antigravity on W1" agent="antigravity" />
        <Avatar kind="you" label="You" agent="claude-code" />
        <Avatar kind="board" label="The board" agent="claude-code" />
      </div>,
    );

    expect(
      [...container.querySelectorAll('[role=img]')].map(avatar => [
        avatar.getAttribute('aria-label'),
        avatar.querySelector('img')?.dataset['agent'] ?? null,
      ]),
    ).toEqual([
      ['Claude Code', 'claude-code'],
      ['Antigravity on W1', 'antigravity'],
      ['You', null],
      ['The board', null],
    ]);
  });
});
