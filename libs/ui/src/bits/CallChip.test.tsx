import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import CallChip from './CallChip';

const chip = () => document.querySelector<HTMLElement>('[data-status]')!;
const wash = () => document.querySelector('[data-wash]');
/** How far its fill has come, of 1. */
const filled = () => Number(styleOf(wash()!).scale.split(' ')[0]);

beforeEach(() => {
  document.documentElement.dataset['motion'] = 'full';
});
afterEach(() => {
  delete document.documentElement.dataset['motion'];
});

describe('CallChip', () => {
  it('says what it does, to what, how it went, and what else it is given', async () => {
    await render(
      <CallChip verb="Edited" target="src/index.ts" status="done">
        <span>+12</span>
      </CallChip>,
    );

    expect(chip().textContent).toBe('Editedsrc/index.ts+12');
    await expect.element(page.getByRole('img', {name: 'done'})).toBeVisible();
  });

  it('slowly fills while it runs, then the fill sweeps away once done', async () => {
    const screen = await render(
      <CallChip verb="Ran" target="pnpm test" status="running" />,
    );
    await expect
      .element(page.getByRole('img', {name: 'running'}))
      .toBeVisible();
    const before = filled();
    expect(before).toBeLessThan(0.5);
    await expect.poll(filled).toBeGreaterThan(before);

    await screen.rerender(
      <CallChip verb="Ran" target="pnpm test" status="done" />,
    );

    await expect.element(page.getByRole('img', {name: 'done'})).toBeVisible();
    await expect.poll(filled).toBe(1);
    await expect
      .poll(() => styleOf(wash()!).clipPath)
      .toBe('inset(100% 0px 0px)');
    expect(styleOf(chip()).animationName).toBe('none');
  });

  it('shakes once when it fails as you watch', async () => {
    const screen = await render(
      <CallChip verb="Ran" target="pnpm lint" status="running" />,
    );

    await screen.rerender(
      <CallChip verb="Ran" target="pnpm lint" status="failed" />,
    );

    expect(styleOf(chip()).animationName).toBe('shake');
    await expect.element(page.getByRole('img', {name: 'failed'})).toBeVisible();
  });

  it('only shows how it went when it was over before you came', async () => {
    const screen = await render(
      <CallChip target="pnpm lint" status="failed" />,
    );
    expect(styleOf(chip()).animationName).toBe('none');
    await screen.unmount();

    await render(<CallChip target="pnpm lint" status="done" />);
    expect(wash()).toBeNull();
  });

  it('neither fills nor shakes under reduced motion', async () => {
    document.documentElement.dataset['motion'] = 'reduce';
    const screen = await render(
      <CallChip target="pnpm lint" status="running" />,
    );
    await new Promise(done => setTimeout(done, 150));
    expect(filled()).toBe(0);

    await screen.rerender(<CallChip target="pnpm lint" status="failed" />);
    expect(styleOf(chip()).animationName).toBe('none');
  });
});
