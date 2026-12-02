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
  it('shows your drag and what the workflow sent Build, from Workflow, with the move’s columns’ colours, and a refusal', async () => {
    await renderAppAfter(async b => {
      const seeded = await seedTask(b);
      await addItem(b, seeded, 'Google OAuth client');
      const {taskId} = seeded;
      // A drag into In progress: the default workflow sends Build its item.
      await b.api.tasks.board.moveWorkItem({
        taskId,
        number: 1,
        to: 'In progress',
      });
      b.refusals.set(seeded.column.done, 'Not passed yet: T2 (failed).');
      await b.api.tasks.board.moveWorkItem({taskId, number: 1, to: 'Done'});
      return `/projects/${seeded.projectId}/tasks/${taskId}/items/1`;
    });

    const told = thread().getByRole('article', {name: /^Workflow at /});
    await expect.element(told).toBeVisible();
    await expect
      .element(told.getByText('Do W1, "Google OAuth client".'))
      .toBeVisible();
    expect(
      thread()
        .getByRole('article', {name: /^You at /})
        .elements(),
    ).toEqual([]);
    await expect
      .element(thread().getByText('You moved it', {exact: true}))
      .toBeVisible();
    expect(marksBy('You moved it')).toEqual(['gray', 'amber']);
    await expect
      .element(
        thread().getByText(
          'Move to Done refused: Not passed yet: T2 (failed).',
          {exact: true},
        ),
      )
      .toBeVisible();
  });

  it('shows what its agent changed and marked: an edit’s line counts, and each mark', async () => {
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
    expect(railLine('✓')?.textContent).toMatch(/^Marked T1 ✓\d\d:\d\d$/);
    expect(railLine('✗')?.textContent).toMatch(
      /^Marked T2 ✗The token shows in a log\.\d\d:\d\d$/,
    );
  });
});

describe('a work item whose agent’s session the workflow cleared', () => {
  /** A time as the page shows it: `14:09`. */
  const hhmm = (at: Date) =>
    `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const agents = () =>
    page
      .getByRole('complementary', {name: 'Properties'})
      .getByRole('region', {name: 'Agents'});

  it('says so on the rail under the old conversation, shows no conversation until the next Send, then a new one', async () => {
    let taskId = '';
    const {backend} = await openStory((b, own) => {
      taskId = b.sessions.find(s => s.id === own)!.taskId!;
      b.workflowSent(taskId, 1, 'n1', 'Review W1.');
      b.agentDoes(own, {type: 'message', text: 'Fix the redirect.'});
      b.clearSession(taskId, 1, 'Build');
    });
    const clearedAt = backend.events.find(
      e => e.type === 'session_cleared',
    )!.createdAt;

    expect(railLine("Workflow cleared Build's session")?.textContent).toBe(
      `Workflow cleared Build's sessionthe next Send to it starts a new conversation${hhmm(clearedAt)}`,
    );
    await expect.element(thread().getByText('Fix the redirect.')).toBeVisible();
    await expect
      .element(agents().getByRole('listitem', {name: 'Build'}))
      .toHaveTextContent(
        `Buildno conversation · cleared at ${hhmm(clearedAt)}`,
      );

    const fresh = backend.workflowSent(taskId, 1, 'n1', 'Review W1 again.');

    await expect
      .element(agents().getByRole('listitem', {name: 'Build'}))
      .toHaveTextContent(
        `Buildidle · a new conversation since ${hhmm(fresh.createdAt)}`,
      );
    await expect
      .element(
        thread()
          .getByRole('article', {name: /^Workflow at /})
          .last(),
      )
      .toMatchTextContent(
        /^WorkflowSend → Buildnew conversation\d\d:\d\dReview W1 again\.$/,
      );
  });
});
