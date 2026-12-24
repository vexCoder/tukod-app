import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {seedTask} from '../../testing/seed';
import {aboutLine, commentOn} from '../../testing/notes';
import {parsePatch} from '../../utils/changes/patch';
import {type OwnedFile, withOwners} from '../../utils/changes/views';
import {FileBlock, type FileBlockProps} from './FileBlock';
import {useReview} from './review-store';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const PATH = 'src/google-client.ts';

/** A grant type W1 changed, a line W1 and W2 both changed, and one nobody's work item did. */
const CLIENT = [
  `diff --git a/${PATH} b/${PATH}`,
  'index 1111111..2222222 100644',
  `--- a/${PATH}`,
  `+++ b/${PATH}`,
  '@@ -84,3 +84,5 @@ export class GoogleClient',
  '   async refresh(token: Token) {',
  "-      grant_type: 'refresh',",
  "+      grant_type: 'refresh_token',",
  '+      refresh_token: token.refresh,',
  '+      // by hand',
  '     });',
  '',
].join('\n');

const [client] = withOwners(parsePatch(CLIENT), [
  {
    path: PATH,
    owners: [1, 2],
    added: [
      {from: 85, to: 85, owners: [1]},
      {from: 86, to: 86, owners: [1, 2]},
    ],
    deleted: [{from: 85, to: 85, owners: [1]}],
  },
]) as [OwnedFile];

/** The file's block for TUK-1, with all changes shown, or as `props` says. */
async function mountBlock(
  props: Partial<FileBlockProps> = {},
  setup?: (b: FakeBackend, taskId: string) => void,
) {
  const onRemember = vi.fn<FileBlockProps['onRemember']>();
  const onFailure = vi.fn<FileBlockProps['onFailure']>();
  let task = '';
  const {screen, backend} = await renderComponent(async b => {
    const {taskId} = await seedTask(b);
    task = taskId;
    setup?.(b, taskId);
    return (
      <FileBlock
        taskId={taskId}
        file={client}
        picked={null}
        memory={undefined}
        onRemember={onRemember}
        onFailure={onFailure}
        {...props}
      />
    );
  });
  await expect.element(block()).toBeVisible();
  /** The task's comments, as the backend has them. */
  const kept = () => backend.codeComments.filter(c => c.taskId === task);
  return {onRemember, onFailure, screen, backend, kept};
}

const block = () => page.getByRole('region', {name: PATH});
const comment = () => block().getByRole('article', {name: /^Comment C/});
const chevron = () => block().getByRole('button', {name: PATH});
/** Each changed line: its number, the work items it is of, and whether it is faded. */
const changed = () =>
  Array.from(
    block()
      .element()
      .querySelectorAll('[data-kind="add"], [data-kind="remove"]'),
    row => [
      `${row.getAttribute('data-kind')} ${row.querySelector('[data-line-number]')?.textContent}`,
      row.getAttribute('title'),
      row.hasAttribute('data-faded'),
    ],
  );

/** Writes `text` under the line that says `line`. */
async function write(line: string, label: string, text: string) {
  await userEvent.hover(block().getByText(line));
  await block().getByRole('button', {name: label}).nth(0).click();
  await userEvent.type(page.getByRole('textbox', {name: 'Comment'}), text);
  await page.getByRole('button', {name: 'Save comment'}).click();
}

describe('FileBlock', () => {
  it('tints each changed line by the work items that changed it, and leaves one of none plain', async () => {
    await mountBlock();

    expect(changed()).toEqual([
      ['remove 85', 'W1', false],
      ['add 85', 'W1', false],
      ['add 86', 'W1, W2', false],
      ['add 87', null, false],
    ]);
  });

  it('keeps the colour of the picked work item’s lines, and fades every other change', async () => {
    await mountBlock({picked: 2});

    expect(changed()).toEqual([
      ['remove 85', null, true],
      ['add 85', null, true],
      ['add 86', 'W1, W2', false],
      ['add 87', null, true],
    ]);
  });

  it('keeps a comment for the last work item that changed the line', async () => {
    const {kept} = await mountBlock();

    await write(
      'refresh_token: token.refresh,',
      'Comment on line 86',
      'Take it from the store.',
    );

    await expect.element(comment()).toBeVisible();
    expect(kept()).toMatchObject([
      {
        number: 1,
        item: 2,
        path: PATH,
        place: aboutLine('new', 86, '+      refresh_token: token.refresh,'),
        text: 'Take it from the store.',
      },
    ]);
  });

  it('keeps a comment for the picked work item when it changed the line too', async () => {
    const {kept} = await mountBlock({picked: 1});

    await write(
      'refresh_token: token.refresh,',
      'Comment on line 86',
      'Take it from the store.',
    );

    await expect.poll(() => kept().map(c => c.item)).toEqual([1]);
  });

  it('keeps a comment on a removed line with where it was, for the work item that removed it', async () => {
    const {kept} = await mountBlock();

    await write("grant_type: 'refresh',", 'Comment on line 85', 'Why?');

    await expect.poll(kept).toMatchObject([
      {
        item: 1,
        place: aboutLine('old', 85, "-      grant_type: 'refresh',"),
      },
    ]);
  });

  it('keeps a comment on a line no work item changed for none', async () => {
    const {kept} = await mountBlock();

    await write('// by hand', 'Comment on line 87', 'Drop this.');

    await expect.poll(() => kept().map(c => c.item)).toEqual([null]);
  });

  it('shows only this task’s comments on this file, to edit and delete', async () => {
    const {kept} = await mountBlock({}, (b, taskId) => {
      const here = {taskId, text: 'Here.'};
      b.codeComments.push(
        commentOn(1, 'src/index.ts', 85, {taskId, text: 'Other file.'}),
        commentOn(2, PATH, 85, here),
        commentOn(3, PATH, 85, {taskId: 'other', text: 'Other task.'}),
      );
    });

    await expect
      .element(comment())
      .toHaveTextContent('C2 · Line 85EditDeleteHere.');
    await comment().getByRole('button', {name: 'Edit'}).click();
    await page.getByRole('textbox', {name: 'Comment'}).fill('Changed.');
    await page.getByRole('button', {name: 'Save comment'}).click();
    await expect
      .element(comment())
      .toHaveTextContent('C2 · Line 85EditDeleteChanged.');
    await comment().getByRole('button', {name: 'Delete'}).click();

    await expect.element(comment()).not.toBeInTheDocument();
    expect(kept().map(c => c.text)).toEqual(['Other file.']);
  });

  it('opens a done comment again once it is edited, what was done about it gone', async () => {
    await mountBlock({}, (b, taskId) => {
      const done = {doneAt: new Date(), outcome: 'It takes 4 ms.'};
      b.codeComments.push(
        commentOn(1, PATH, 85, {taskId, text: 'Is it fast?', ...done}),
      );
    });

    await expect
      .element(comment())
      .toHaveTextContent(
        'C1 · Line 85 · doneEditDeleteIs it fast?It takes 4 ms.',
      );
    await comment().getByRole('button', {name: 'Edit'}).click();
    await page.getByRole('textbox', {name: 'Comment'}).fill('And with more?');
    await page.getByRole('button', {name: 'Save comment'}).click();

    await expect
      .element(comment())
      .toHaveTextContent('C1 · Line 85EditDeleteAnd with more?');
  });

  it('says why a comment couldn’t be saved or deleted, and keeps it', async () => {
    const {backend, onFailure} = await mountBlock({}, (b, taskId) => {
      b.codeComments.push(commentOn(1, PATH, 85, {taskId, text: 'Here.'}));
    });
    const refuse = async () => {
      throw new Error('The disk is full.');
    };
    Object.assign(backend.api.tasks.codeComments, {
      editComment: refuse,
      removeComment: refuse,
    });

    await comment().getByRole('button', {name: 'Delete'}).click();
    await expect
      .poll(() => onFailure.mock.calls)
      .toEqual([['The disk is full.']]);
    await comment().getByRole('button', {name: 'Edit'}).click();
    await page.getByRole('textbox', {name: 'Comment'}).fill('Changed.');
    await page.getByRole('button', {name: 'Save comment'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The disk is full.');
    await expect
      .element(page.getByRole('textbox', {name: 'Comment'}))
      .toHaveValue('Changed.');
  });

  it('only shows its comments when it can only be read', async () => {
    await mountBlock({readOnly: true}, (b, taskId) => {
      b.codeComments.push(commentOn(1, PATH, 85, {taskId, text: 'Here.'}));
    });

    await expect.element(comment()).toHaveTextContent('C1 · Line 85Here.');
    expect(
      block()
        .getByRole('button')
        .elements()
        .map(b => b.getAttribute('aria-label')),
    ).toEqual([PATH]);
  });

  const withText = (b: FakeBackend) =>
    b.blobs.set(
      '2222222',
      Array.from({length: 120}, (_, i) => `// line ${i + 1}`).join('\n'),
    );

  it('takes comments on the lines it leaves out', async () => {
    const {kept} = await mountBlock({}, withText);
    await block().getByRole('button', {name: 'Show more lines above'}).click();
    await write('// line 80', 'Comment on line 80', 'Drop this.');

    await expect.poll(kept).toMatchObject([
      {
        item: null,
        path: PATH,
        place: aboutLine('new', 80, ' // line 80'),
        text: 'Drop this.',
      },
    ]);
  });

  it('shows the lines it leaves out that have a comment', async () => {
    await mountBlock({}, (b, taskId) => {
      withText(b);
      const place = aboutLine('new', 80, ' // line 80');
      b.codeComments.push(commentOn(1, PATH, 80, {taskId, place}));
    });

    await expect.element(block().getByText('// line 80')).toBeVisible();
    await expect.element(comment()).toBeVisible();
    expect(block().getByText('// line 79').elements()).toEqual([]);
  });

  it('keeps what was folded before, without the comments that are the task’s own now', async () => {
    const folds = {'task-1': {'whole:src/a.ts': {fingerprint: 'v1'}}};
    localStorage.setItem(
      'tukod.review',
      JSON.stringify({
        state: {notes: {'task-1': [{id: 'note-1', text: 'Hm.'}]}, folds},
        version: 1,
      }),
    );

    await useReview.persist.rehydrate();

    expect(useReview.getState().folds).toEqual(folds);
    expect(JSON.parse(localStorage.getItem('tukod.review')!)).toEqual({
      state: {folds},
      version: 2,
    });
  });

  it('tells what the person did to it, and shows it as they left that version', async () => {
    const {onRemember} = await mountBlock({
      memory: {fingerprint: client.fingerprint, collapsed: true},
    });

    await expect.element(chevron()).toHaveAttribute('aria-expanded', 'false');
    await chevron().click();

    expect(onRemember.mock.calls).toEqual([[{collapsed: false}]]);
  });

  it('opens again once the file changed since it was collapsed', async () => {
    const {onRemember} = await mountBlock({
      memory: {fingerprint: 'before', collapsed: true},
    });

    await expect.element(chevron()).toHaveAttribute('aria-expanded', 'true');
    await chevron().click();

    expect(onRemember.mock.calls).toEqual([[{collapsed: true}]]);
  });

  it('folds a file that changes more than 400 lines until asked for its diff', async () => {
    const {onRemember} = await mountBlock({
      file: {...client, added: 400, removed: 1},
    });

    await expect
      .element(block().getByText('Folded: 401 changed lines'))
      .toBeVisible();
    await block().getByRole('button', {name: 'Show the diff'}).click();

    expect(onRemember.mock.calls).toEqual([[{unfolded: true}]]);
  });

  it('names the work items that changed it, each picking it', async () => {
    const onPick = vi.fn<() => void>();
    await mountBlock({owners: [{label: 'W1', color: 'blue', onPick}]});

    await block().getByRole('button', {name: 'W1'}).click();

    expect(onPick).toHaveBeenCalledOnce();
  });
});
