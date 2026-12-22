import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {FAKE_BASE, type FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, seedTask} from '../../testing/seed';
import {LIVE_EVERY, type TaskChanges, useTaskChanges} from './use-diffs';

afterEach(() => {
  vi.useRealTimers();
});

const PATCH = [
  'diff --git a/logo.png b/logo.png',
  'index bbbbbbb..ccccccc 100644',
  'Binary files a/logo.png and b/logo.png differ',
  'diff --git a/src/index.ts b/src/index.ts',
  'index 4444444..5555555 100644',
  '--- a/src/index.ts',
  '+++ b/src/index.ts',
  '@@ -1,2 +1,4 @@',
  ' one',
  '-two',
  '+2',
  '+3',
  '+4',
  '',
].join('\n');

/** The hook's latest answer for TUK-1, once `more` has set it up. */
async function mountHook(
  working: boolean,
  more: (b: FakeBackend, taskId: string) => void = () => {},
) {
  const answers: TaskChanges[] = [];
  let taskId = '';
  function Changes() {
    const changes = useTaskChanges(taskId, working);
    answers.push(changes);
    return <p>{changes.loaded ? 'loaded' : 'loading'}</p>;
  }
  const mounted = await renderComponent(async b => {
    ({taskId} = await seedTask(b));
    more(b, taskId);
    return <Changes />;
  });
  await expect.element(page.getByText('loaded')).toBeVisible();
  return {...mounted, taskId, answers, last: () => answers.at(-1)!};
}

describe('useTaskChanges', () => {
  it('has nothing until the diff has come', async () => {
    const {answers} = await mountHook(false, (b, id) => b.setDiff(id, PATCH));

    expect(answers[0]).toEqual({
      loaded: false,
      files: [],
      base: null,
      failure: null,
    });
  });

  it('gives the files with their sizes and each line’s work items, both ends of a run included', async () => {
    const {last} = await mountHook(false, (b, id) =>
      b.setDiff(id, PATCH, {
        binaries: [{path: 'logo.png', before: 10, after: 20}],
        files: [
          {path: 'logo.png', owners: [2], added: [], deleted: []},
          {
            path: 'src/index.ts',
            owners: [1, 2],
            added: [
              {from: 2, to: 3, owners: [1]},
              {from: 4, to: 4, owners: [1, 2]},
            ],
            deleted: [{from: 2, to: 2, owners: [2]}],
          },
        ],
      }),
    );

    const {files, base, failure} = last();
    expect(files.map(f => [f.path, f.owners, f.binary])).toEqual([
      ['logo.png', [2], {oldSize: 10, newSize: 20}],
      ['src/index.ts', [1, 2], null],
    ]);
    expect(
      files[1]!.hunks.flatMap(h => h.lines.map(l => [l.text, l.owners])),
    ).toEqual([
      ['one', undefined],
      ['two', [2]],
      ['2', [1]],
      ['3', [1]],
      ['4', [1, 2]],
    ]);
    expect(base).toEqual({branch: 'dev', commit: FAKE_BASE});
    expect(failure).toBeNull();
  });

  it('says why the diff couldn’t be read, as loaded with no files', async () => {
    const {last} = await mountHook(false, b => {
      b.api.tasks.taskDiff = async () => {
        throw new Error('git is not there.');
      };
    });

    expect(last()).toEqual({
      loaded: true,
      files: [],
      base: null,
      failure: 'git is not there.',
    });
  });

  it('asks again every few seconds while an agent works', async () => {
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval']});
    const {backend, taskId, last} = await mountHook(true);
    const before = callsTo(backend, 'tasks.taskDiff').length;
    backend.setDiff(taskId, PATCH);

    await vi.advanceTimersByTimeAsync(LIVE_EVERY - 1);
    expect(callsTo(backend, 'tasks.taskDiff')).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);

    await expect
      .poll(() => last().files.map(f => f.path))
      .toEqual(['logo.png', 'src/index.ts']);
    expect(callsTo(backend, 'tasks.taskDiff')).toHaveLength(before + 1);
  });

  it('doesn’t ask again on its own while none works', async () => {
    vi.useFakeTimers({toFake: ['setInterval', 'clearInterval']});
    await mountHook(false);

    expect(vi.getTimerCount()).toBe(0);
  });
});
