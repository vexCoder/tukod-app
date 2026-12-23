import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, seedTask} from '../../testing/seed';
import {parsePatch} from '../../utils/changes/patch';
import type {OwnedFile} from '../../utils/changes/views';
import {useFileText} from './use-file-text';

/** `a.ts`, changed from the blob `before` to `after`. */
const changed = (before: string, after: string): OwnedFile => ({
  ...parsePatch(
    [
      'diff --git a/a.ts b/a.ts',
      `index ${before}..${after} 100644`,
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1 +1 @@',
      '-one',
      '+two',
      '',
    ].join('\n'),
  )[0]!,
  owners: [],
});

/** What the hook gives for each file in turn: a press moves to the next. */
async function mountHook(
  files: readonly OwnedFile[],
  more: (b: FakeBackend) => void,
  wanted = true,
) {
  let taskId = '';
  function Text() {
    const [at, setAt] = useState(0);
    const {file, text} = useFileText(taskId, files[at]!, wanted);
    return (
      <button type="button" onClick={() => setAt(at + 1)}>
        {`${file.blobs.after}: ${text.before} to ${text.after}`}
      </button>
    );
  }
  const mounted = await renderComponent(async b => {
    ({taskId} = await seedTask(b));
    more(b);
    return <Text />;
  });
  return {...mounted, taskId};
}

const said = () => page.getByRole('button');

describe('useFileText', () => {
  it('reads both sides of the file, with the line ends the diff has', async () => {
    const {backend, taskId} = await mountHook([changed('aa', 'bb')], b => {
      b.blobs.set('aa', 'one\r\n').set('bb', 'two\n');
    });

    await expect
      .poll(() => said().element().textContent)
      .toBe('bb: one\n to two\n');
    expect(callsTo(backend, 'tasks.fileText')).toEqual([
      {id: taskId, blob: 'aa'},
      {id: taskId, blob: 'bb'},
    ]);
  });

  it('reads only the side a new file has, and nothing until it is wanted', async () => {
    const fresh = await mountHook([changed('00', 'bb')], b => {
      b.blobs.set('bb', 'two');
    });
    await expect.element(said()).toHaveTextContent('bb: null to two');
    expect(callsTo(fresh.backend, 'tasks.fileText')).toHaveLength(1);
    await fresh.screen.unmount();

    const {backend} = await mountHook([changed('aa', 'bb')], () => {}, false);

    await expect.element(said()).toHaveTextContent('bb: null to null');
    expect(callsTo(backend, 'tasks.fileText')).toEqual([]);
  });

  it('keeps the file there was, with its text, until the changed one’s has come', async () => {
    let answer!: () => void;
    const held = new Promise<void>(resolve => (answer = resolve));
    await mountHook([changed('aa', 'bb'), changed('aa', 'cc')], b => {
      b.blobs.set('aa', 'one').set('bb', 'two').set('cc', 'three');
      const {fileText} = b.api.tasks;
      b.api.tasks.fileText = async input => {
        if (input.blob === 'cc') await held;
        return fileText(input);
      };
    });
    await expect.element(said()).toHaveTextContent('bb: one to two');

    await said().click();
    await new Promise(resolve => setTimeout(resolve, 50));
    await expect.element(said()).toHaveTextContent('bb: one to two');
    answer();

    await expect.element(said()).toHaveTextContent('cc: one to three');
  });

  it('shows the changed file all the same when its text can’t be read', async () => {
    await mountHook([changed('aa', 'bb'), changed('aa', 'cc')], b => {
      b.blobs.set('aa', 'one').set('bb', 'two');
    });
    await expect.element(said()).toHaveTextContent('bb: one to two');

    await said().click();

    await expect.element(said()).toHaveTextContent('cc: one to null');
  });
});
