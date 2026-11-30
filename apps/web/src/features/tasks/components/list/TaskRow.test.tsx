import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {Task} from '@/lib/api';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {type TaskInfo, TaskRow} from './TaskRow';

const NOW = new Date('2026-11-30T12:00:00Z');
const MINUTE = 60_000;

/** LIN-1 Google auth, changed as `change` says, in its row with `info`. */
async function mountRow(
  info: TaskInfo | undefined,
  change: Partial<Task> = {},
) {
  let task!: Task;
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend);
    task = {
      ...(await backend.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      })),
      updatedAt: new Date(NOW.getTime() - 3 * 60 * MINUTE),
      ...change,
    };
    return <TaskRow task={task} info={info} now={NOW} />;
  });
  const link = page.getByRole('link', {name: 'Google auth'});
  await expect.element(link).toBeVisible();
  return {...mounted, task, link};
}

/** The row's text, from its key to its age. */
const rowText = (link: ReturnType<typeof page.getByRole>) =>
  link.element().parentElement?.textContent;

/** The classes of the Lucide icon an element draws, like `lucide-circle-x`. */
const iconIn = (element: Element) => [
  ...(element.querySelector('svg')?.classList ?? []),
];

describe('TaskRow', () => {
  it('opens a task being planned at its plan', async () => {
    const {link, task} = await mountRow(undefined);

    await expect
      .element(link)
      .toHaveAttribute(
        'href',
        `/projects/${task.projectId}/tasks/${task.id}/plan`,
      );
  });

  it('opens a started task at its board', async () => {
    const {link, task} = await mountRow(undefined, {status: 'in_progress'});

    await expect
      .element(link)
      .toHaveAttribute(
        'href',
        `/projects/${task.projectId}/tasks/${task.id}/board`,
      );
  });

  it('shows its key, title, type and age since the task changed, until its info is in', async () => {
    const {link} = await mountRow(undefined);

    expect(rowText(link)).toBe('LIN-1Google authfeat3h');
  });

  it('counts its work items done, and its age from when anything about it changed', async () => {
    const {link} = await mountRow({
      progress: {done: 2, total: 5, awaitingOk: 0},
      line: null,
      at: new Date(NOW.getTime() - 12 * MINUTE),
    });

    expect(rowText(link)).toBe('LIN-1Google auth2/5feat12m');
    await expect
      .element(page.getByLabelText('2/5 work items'))
      .not.toHaveClass('text-done');
  });

  it('marks the count done once every work item is', async () => {
    await mountRow({
      progress: {done: 3, total: 3, awaitingOk: 0},
      line: null,
      at: NOW,
    });

    await expect
      .element(page.getByLabelText('3/3 work items'))
      .toHaveClass('text-done');
  });

  it('counts nothing while the task has no work items', async () => {
    const {link} = await mountRow({
      progress: {done: 0, total: 0, awaitingOk: 0},
      line: null,
      at: NOW,
    });

    expect(rowText(link)).toBe('LIN-1Google authfeatnow');
  });

  it('shows its line: whose it is, its words and its code', async () => {
    const {link} = await mountRow({
      progress: {done: 0, total: 1, awaitingOk: 0},
      line: {
        tone: 'needs-you',
        mark: 'asks',
        of: 'W1',
        text: 'Asks to run',
        code: 'pnpm db:migrate',
        id: 'asks-t9',
      },
      at: NOW,
    });

    expect(rowText(link)).toBe(
      'LIN-1Google authW1Asks to runpnpm db:migrate0/1featnow',
    );
  });

  it.each([
    ['question', 'needs-you', 'circle-question-mark'],
    ['approve', 'needs-you', 'circle-check'],
    ['waiting', 'needs-you', 'triangle-alert'],
    ['failed', 'failed', 'circle-x'],
  ] as const)('shows a %s line with its icon', async (mark, tone, icon) => {
    await mountRow({
      progress: null,
      line: {tone, mark, text: 'Something', id: mark},
      at: NOW,
    });

    const line = page.getByText('Something').element().closest('[data-tone]');
    expect(line?.getAttribute('data-tone')).toBe(tone);
    expect(iconIn(line!)).toContain(`lucide-${icon}`);
  });
});
