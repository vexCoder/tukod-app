import {describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {AgentLogo} from './AgentLogo';

describe('AgentLogo', () => {
  it('is each coding agent’s own logo, 14 unless given, and says nothing itself', async () => {
    const {container} = await render(
      <div>
        <AgentLogo agent="claude-code" />
        <AgentLogo agent="antigravity" size={16} />
      </div>,
    );
    const [claude, antigravity] = [...container.querySelectorAll('img')];

    // Its picture really loads: it has a size of its own.
    await expect.poll(() => claude!.naturalWidth).toBe(24);
    await expect.poll(() => antigravity!.naturalWidth).toBe(24);
    expect(claude!.src).not.toBe(antigravity!.src);
    expect([claude!.width, antigravity!.width]).toEqual([14, 16]);
    expect([claude!.alt, antigravity!.alt]).toEqual(['', '']);
  });

  it('is the bot for an agent it has no logo for, or that is not known', async () => {
    const {container} = await render(
      <div>
        <AgentLogo agent="codex" />
        <AgentLogo agent={undefined} />
      </div>,
    );

    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelectorAll('svg.lucide-bot')).toHaveLength(2);
  });
});
