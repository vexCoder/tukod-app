import {FileText, Terminal} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  Activity,
  ChatEvent,
  Mono,
  Output,
  PermissionPrompt,
  PlanSteps,
  Thinking,
  Verb,
} from './ChatEvent';

const FAILED = '#e5534b';

describe('ChatEvent', () => {
  it('says what happened in a line, with its time', async () => {
    await render(
      <Activity>
        <ChatEvent icon={FileText} time="14:02">
          <Verb>Read</Verb>
          <Mono>src/index.ts</Mono>
        </ChatEvent>
      </Activity>,
    );

    await expect
      .element(page.getByText('Readsrc/index.ts14:02'))
      .toBeInTheDocument();
  });

  it('joins a run of events with the rail, from the first icon’s centre to the last’s', async () => {
    await render(
      <Activity>
        <ChatEvent icon={FileText}>
          <Verb>Read</Verb>
          <Mono>a.ts</Mono>
        </ChatEvent>
        <ChatEvent icon={FileText}>
          <Verb>Read</Verb>
          <Mono>b.ts</Mono>
        </ChatEvent>
        <ChatEvent icon={FileText}>
          <Verb>Read</Verb>
          <Mono>c.ts</Mono>
        </ChatEvent>
      </Activity>,
    );

    const rails = [...document.querySelectorAll('[data-rail]')].filter(
      rail => getComputedStyle(rail).display !== 'none',
    );
    const icons = [...document.querySelectorAll('svg')];
    const middle = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    // Two pieces: from the first icon to the second, and on to the third.
    expect(rails).toHaveLength(2);
    expect(rails[0]!.getBoundingClientRect().top).toBeCloseTo(
      middle(icons[0]!),
      0,
    );
    expect(rails[1]!.getBoundingClientRect().bottom).toBeCloseTo(
      middle(icons[2]!),
      0,
    );
    expect(rails[0]!.getBoundingClientRect().bottom).toBeCloseTo(
      rails[1]!.getBoundingClientRect().top,
      0,
    );
  });

  it('draws no rail for a lone event', async () => {
    await render(
      <Activity>
        <ChatEvent icon={FileText}>
          <Verb>Read</Verb>
          <Mono>a.ts</Mono>
        </ChatEvent>
      </Activity>,
    );

    await expect.element(page.getByText('a.ts')).toBeVisible();
    // No line in the rail's colour shows anywhere.
    const lines = [...document.querySelectorAll('span')].filter(span => {
      const look = getComputedStyle(span);
      return (
        look.backgroundColor === 'rgb(35, 36, 40)' &&
        look.display !== 'none' &&
        span.getBoundingClientRect().height > 0
      );
    });
    expect(lines).toEqual([]);
  });

  it('opens what it printed from its line', async () => {
    await render(
      <ChatEvent
        icon={Terminal}
        tone="text-failed"
        time="14:19"
        detail={
          <Output
            lines={[
              {text: '$ pnpm lint', tone: 'muted'},
              {text: 'error  Unexpected console statement', tone: 'failed'},
            ]}
          />
        }
      >
        <Verb>Ran</Verb>
        <Mono>pnpm lint</Mono>
      </ChatEvent>,
    );
    const line = page.getByRole('button', {name: 'Ran pnpm lint'});

    await expect.element(line).toHaveAttribute('aria-expanded', 'false');
    await line.click();

    const error = page.getByText('error  Unexpected console statement');
    await expect.element(error).toBeVisible();
    expect(styleOf(error.element()).color).toBe(rgb(FAILED));
  });

  it('shows the plan’s steps, done, doing and to do', async () => {
    await render(
      <PlanSteps
        steps={[
          {text: 'Read the auth module', state: 'done'},
          {text: 'Add the Google OAuth client', state: 'doing'},
          {text: 'Run the tests', state: 'todo'},
        ]}
      />,
    );

    expect(
      page
        .getByRole('listitem')
        .elements()
        .map(s => [s.textContent, s.getAttribute('data-state')]),
    ).toEqual([
      ['Read the auth module', 'done'],
      ['Add the Google OAuth client', 'doing'],
      ['Run the tests', 'todo'],
    ]);
    const doing = page.getByText('Add the Google OAuth client').element();
    expect(styleOf(doing.querySelector('svg') as Element).animationName).toBe(
      'spin',
    );
  });

  it('shows the agent thinking, and what it thinks', async () => {
    await render(
      <Thinking took="4s" thought="W3 is in Build with its own agent." />,
    );

    await expect.element(page.getByText('Thinking…')).toBeVisible();
    await expect.element(page.getByText('4s')).toBeVisible();
    await expect
      .element(page.getByText('W3 is in Build with its own agent.'))
      .toBeVisible();
  });

  it('asks before the agent runs something, and answers', async () => {
    const onAllow = vi.fn<() => void>();
    const onReject = vi.fn<() => void>();
    await render(
      <PermissionPrompt
        command="rm -rf node_modules/.vite"
        onAllow={onAllow}
        onReject={onReject}
      />,
    );

    await expect
      .element(page.getByText('rm -rf node_modules/.vite'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Allow'}).click();
    await page.getByRole('button', {name: 'Reject'}).click();

    expect(onAllow).toHaveBeenCalledOnce();
    expect(onReject).toHaveBeenCalledOnce();
  });
});
