import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {OneLine} from '../../utils/board/one-line';
import {LineOf} from './LineOf';

/** The line's tone, and the classes of the Lucide icon it draws, like `lucide-circle-x`. */
function drawn() {
  const line = page.getByText('Something').element().closest('[data-tone]')!;
  return {
    tone: line.getAttribute('data-tone'),
    icon: [...(line.querySelector('svg')?.classList ?? [])],
  };
}

const line = (fields: Partial<OneLine>): OneLine => ({
  tone: 'working',
  about: 'tool',
  text: 'Something',
  id: 'e1',
  ...fields,
});

describe('LineOf', () => {
  it('shows a tool call with its tool’s icon', async () => {
    await render(<LineOf line={line({about: 'tool', tool: 'execute'})} />);

    expect(drawn().icon).toContain('lucide-terminal');
  });

  it('shows a tool call of no known tool with a wrench', async () => {
    await render(<LineOf line={line({about: 'tool'})} />);

    expect(drawn().icon).toContain('lucide-wrench');
  });

  it.each([
    ['refused', 'failed', 'lucide-ban'],
    ['loop', 'needs-you', 'lucide-triangle-alert'],
    ['turn', 'failed', 'lucide-circle-x'],
    ['permission', 'needs-you', 'lucide-triangle-alert'],
    ['question', 'needs-you', 'lucide-circle-question-mark'],
    ['message', 'quiet', 'lucide-message-square'],
  ] as const)(
    'shows a line about a %s with its icon and tone',
    async (about, tone, icon) => {
      await render(<LineOf line={line({about, tone})} />);

      expect(drawn()).toEqual({tone, icon: expect.arrayContaining([icon])});
    },
  );

  it('shows whose it is and its code beside its words', async () => {
    await render(
      <LineOf
        line={line({
          about: 'turn',
          tone: 'failed',
          of: 'W2',
          code: 'pnpm test',
        })}
      />,
    );

    expect(
      page.getByText('Something').element().closest('[data-tone]')!.textContent,
    ).toBe('W2Somethingpnpm test');
  });
});
