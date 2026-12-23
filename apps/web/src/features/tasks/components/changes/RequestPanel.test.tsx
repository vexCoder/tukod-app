import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {aboutLine} from '../../testing/notes';
import type {ReviewNote} from '../../utils/changes/notes';
import {RequestPanel, type RequestPanelProps} from './RequestPanel';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** A note on a line of `path`, for W`number`. */
const note = (
  number: number | null,
  path: string,
  line: number,
  text: string,
): ReviewNote => ({
  id: `${path}-${line}`,
  number,
  path,
  ...aboutLine('new', line, `+line ${line}`),
  text,
});

/** Asking for changes to TUK-1, in Review with W1 and W2 done. */
async function openPanel(
  props: Partial<RequestPanelProps> = {},
  more?: (b: FakeBackend, seeded: Seeded) => void,
) {
  const onAsked = vi.fn<() => void>();
  const onCancel = vi.fn<() => void>();
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {status: 'done'});
    await addItem(b, seeded, 'Callback route', {status: 'done'});
    b.changeTask(seeded.taskId, {columnId: seeded.column.review});
    more?.(b, seeded);
    return (
      <RequestPanel
        task={{id: seeded.taskId, projectId: seeded.projectId}}
        about={null}
        notes={[]}
        paths={['src/a.ts', 'src/b.ts']}
        items={[1, 2]}
        started
        onAsked={onAsked}
        onCancel={onCancel}
        {...props}
      />
    );
  });
  await expect.element(form()).toBeVisible();
  return {...mounted, ...seeded, onAsked, onCancel};
}

const form = () => page.getByRole('form', {name: 'Request changes'});
const ask = () => form().getByRole('button', {name: /^Request changes/});
const words = () => form().getByRole('textbox');
const asked = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.board.requestChanges');

describe('RequestPanel', () => {
  it('asks for nothing while nothing is written and there are no notes', async () => {
    const {backend} = await openPanel();

    await expect
      .element(
        form().getByText('Write what should change, or add notes on the lines'),
      )
      .toBeVisible();
    await expect.element(ask()).toBeDisabled();
    await words().fill('   ');
    await expect.element(ask()).toBeDisabled();
    expect(asked(backend)).toEqual([]);
  });

  it('sends words about the whole task to the agent that answers for it, saying so first', async () => {
    const {backend, taskId, onAsked} = await openPanel();
    await expect
      .element(form().getByLabelText('What should change'))
      .toHaveFocus();

    await words().fill(' Add sign-out ');
    await expect
      .element(form().getByText('Sends what you wrote to Build.'))
      .toBeVisible();
    await ask().click();

    await expect.poll(() => onAsked.mock.calls).toEqual([[]]);
    expect(asked(backend)).toEqual([{taskId, text: 'Add sign-out'}]);
  });

  it('has the picked work item done again from words about it', async () => {
    const {backend, taskId, onAsked} = await openPanel({about: 2});

    await form()
      .getByLabelText('What W2 should change')
      .fill('Check the state too');
    await expect
      .element(
        form().getByText('Sends what you wrote to Build. W2 is done again.'),
      )
      .toBeVisible();
    await ask().click();

    await expect.poll(() => onAsked.mock.calls).toEqual([[]]);
    expect(asked(backend)).toEqual([
      {taskId, items: [{number: 2, text: 'Check the state too'}]},
    ]);
  });

  it('sends the notes alone, each to its work item in the diff’s order, and those of none about the whole task', async () => {
    const {backend, taskId, onAsked} = await openPanel(
      {
        notes: [
          note(2, 'src/b.ts', 4, 'Rename it.'),
          note(1, 'src/b.ts', 9, 'Second.'),
          note(1, 'src/a.ts', 3, 'First.'),
          note(null, 'src/a.ts', 7, 'Drop this.'),
        ],
      },
      (b, seeded) => {
        b.startItem(seeded.taskId, 2, 'Reviewer');
        b.finishItem(seeded.taskId, 2);
      },
    );
    await expect.element(ask()).toHaveTextContent('Request changes, 4');

    await expect
      .element(
        form().getByText(
          'Sends 4 comments to Build and Reviewer. W1 and W2 are done again.',
        ),
      )
      .toBeVisible();
    await expect
      .element(words())
      .toHaveAttribute('placeholder', 'Anything besides your notes');
    await ask().click();

    await expect.poll(() => onAsked.mock.calls).toEqual([[]]);
    expect(asked(backend)).toEqual([
      {
        taskId,
        items: [
          {
            number: 1,
            text: 'First.\n\nsrc/a.ts, line 3:\n```diff\n+line 3\n```\n\nSecond.\n\nsrc/b.ts, line 9:\n```diff\n+line 9\n```',
          },
          {
            number: 2,
            text: 'Rename it.\n\nsrc/b.ts, line 4:\n```diff\n+line 4\n```',
          },
        ],
        text: 'Drop this.\n\nsrc/a.ts, line 7:\n```diff\n+line 7\n```',
      },
    ]);
  });

  it('says it is kept while no agent has started on the task', async () => {
    await openPanel({about: 1, started: false});

    await words().fill('Again');

    await expect
      .element(form().getByText('Kept until work starts.'))
      .toBeVisible();
    await expect.element(ask()).toBeEnabled();
  });

  it('stays open with what was written, saying why it couldn’t be asked, until it can', async () => {
    const {backend, onAsked} = await openPanel({about: 1});
    const {requestChanges} = backend.api.tasks.board;
    backend.api.tasks.board.requestChanges = async () => {
      throw new Error('The board is busy.');
    };

    await words().fill('Again');
    await ask().click();

    await expect
      .element(form().getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    await expect.element(words()).toHaveValue('Again');
    expect(onAsked).not.toHaveBeenCalled();

    backend.api.tasks.board.requestChanges = requestChanges;
    await ask().click();
    await expect.poll(() => onAsked.mock.calls).toEqual([[]]);
    expect(form().getByRole('alert').elements()).toEqual([]);
  });

  it('asks for nothing on Cancel', async () => {
    const {backend, onAsked, onCancel} = await openPanel({about: 1});

    await words().fill('Again');
    await form().getByRole('button', {name: 'Cancel'}).click();

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onAsked).not.toHaveBeenCalled();
    expect(asked(backend)).toEqual([]);
  });
});
