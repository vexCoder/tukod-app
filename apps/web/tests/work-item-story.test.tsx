import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {addItem, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

// The window as the design draws it: the page beside its properties.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const thread = () => page.getByRole('log', {name: 'Thread'});

/** The line on the story's rail that holds `text`, from its icon to its time. */
const railLine = (text: string) =>
  thread().getByText(text, {exact: true}).element().closest('.min-h-22');

/** The colours of the column marks on the line that holds `text`, in order. */
const marksBy = (text: string) =>
  [...(railLine(text)?.querySelectorAll('[data-color]') ?? [])].map(mark =>
    mark.getAttribute('data-color'),
  );

/**
 * W1 of TUK-1, Google auth, in progress, on its page, its own session's
 * story as `story` tells it.
 */
async function openStory(story: (b: FakeBackend, sessionId: string) => void) {
  return renderAppAfter(async b => {
    const seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {column: 'doing'});
    const own = b.addWorkItemSession(seeded.taskId, 1);
    story(b, own.id);
    return `/projects/${seeded.projectId}/tasks/${seeded.taskId}/items/1`;
  });
}

describe('a work item’s story', () => {
  it('shows what the board told its agent by the column it came from, and its moves and refusals with their columns’ colours', async () => {
    await openStory((b, own) => {
      b.agentDoes(own, {
        type: 'event',
        event: 'moved',
        data: {
          transition: 'Start',
          from: 'Todo',
          to: 'In progress',
          colors: {from: 'gray', to: 'amber'},
          by: 'person',
        },
      });
      b.agentDoes(own, {
        type: 'event',
        event: 'prompt',
        data: {
          text: 'W1 has come into "In progress".',
          source: {column: 'In progress'},
        },
      });
      b.agentDoes(own, {
        type: 'event',
        event: 'move_refused',
        data: {
          transition: 'Finish',
          from: 'In progress',
          to: 'Review',
          colors: {from: 'amber', to: 'indigo'},
          action: 'test_cases_passed',
          message: 'Not passed yet: T2 (failed).',
        },
      });
    });

    const told = thread().getByRole('article', {name: /^In progress at /});
    await expect.element(told).toBeVisible();
    await expect.element(told.getByText('step instructions')).toBeVisible();
    await expect
      .element(told.getByText('W1 has come into "In progress".'))
      .toBeVisible();
    expect(
      thread()
        .getByRole('article', {name: /^You at /})
        .elements(),
    ).toEqual([]);
    await expect
      .element(thread().getByText('Moved', {exact: true}))
      .toBeVisible();
    expect(marksBy('Moved')).toEqual(['gray', 'amber']);
    expect(marksBy('Finish: Not passed yet: T2 (failed).')).toEqual([
      'amber',
      'indigo',
    ]);
  });

  it('shows what its agent changed, checked and marked: an edit’s line counts, a check’s output on demand, and each mark', async () => {
    await openStory((b, own) => {
      b.agentDoes(own, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'completed',
          locations: [{path: 'W:\\worktrees\\TUK-1\\google-client.ts'}],
          content: [
            {
              type: 'diff',
              path: 'W:\\worktrees\\TUK-1\\google-client.ts',
              oldText: 'log(token);\nreturn token;\n',
              newText: 'return token;\n',
            },
          ],
        },
      });
      b.agentDoes(own, {
        type: 'event',
        event: 'check_ran',
        data: {
          command: 'pnpm lint',
          folder: 'W:\\worktrees\\TUK-1',
          exitCode: 1,
          timedOut: false,
          output: '89:5  error  Unexpected console statement',
        },
      });
      b.agentDoes(own, {
        type: 'event',
        event: 'test_marked',
        data: {number: 1, status: 'passed', note: null},
      });
      b.agentDoes(own, {
        type: 'event',
        event: 'test_marked',
        data: {number: 2, status: 'failed', note: 'The token shows in a log.'},
      });
    });

    await expect
      .element(thread().getByLabelText('0 lines added, 1 removed'))
      .toBeVisible();
    const check = thread().getByRole('button', {
      name: /Check failed.*pnpm lint.*exit 1/,
    });
    await expect.element(check).toBeVisible();
    await expect
      .element(thread().getByText('89:5 error Unexpected console statement'))
      .not.toBeInTheDocument();
    await check.click();
    await expect
      .element(thread().getByText('89:5 error Unexpected console statement'))
      .toBeVisible();
    expect(railLine('✓')?.textContent).toMatch(/^Marked T1 ✓\d\d:\d\d$/);
    expect(railLine('✗')?.textContent).toMatch(
      /^Marked T2 ✗The token shows in a log\.\d\d:\d\d$/,
    );
  });
});
