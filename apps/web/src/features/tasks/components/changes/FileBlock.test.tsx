import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {aboutLine} from '../../testing/notes';
import {parsePatch} from '../../utils/changes/patch';
import {type OwnedFile, withOwners} from '../../utils/changes/views';
import {FileBlock, type FileBlockProps} from './FileBlock';
import {useReview} from './review-store';

const initialReview = useReview.getState();

beforeEach(async () => {
  useReview.setState(initialReview, true);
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

/** The file's block for task-1, with all changes shown, or as `props` says. */
async function mountBlock(
  props: Partial<FileBlockProps> = {},
  setup?: (b: FakeBackend) => void,
) {
  const onRemember = vi.fn<FileBlockProps['onRemember']>();
  const {screen} = await renderComponent(b => {
    setup?.(b);
    return (
      <FileBlock
        taskId="task-1"
        file={client}
        picked={null}
        memory={undefined}
        onRemember={onRemember}
        {...props}
      />
    );
  });
  await expect.element(block()).toBeVisible();
  return {onRemember, screen};
}

const block = () => page.getByRole('region', {name: PATH});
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
const notesOf = (taskId: string) => useReview.getState().notes[taskId] ?? [];

/** Writes `text` under the line that says `line`. */
async function write(line: string, label: string, text: string) {
  await userEvent.hover(block().getByText(line));
  await block().getByRole('button', {name: label}).nth(0).click();
  await userEvent.type(page.getByRole('textbox', {name: 'Review note'}), text);
  await page.getByRole('button', {name: 'Save note'}).click();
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

  it('keeps a note for the last work item that changed the line', async () => {
    await mountBlock();

    await write(
      'refresh_token: token.refresh,',
      'Add a review note on line 86',
      'Take it from the store.',
    );

    expect(notesOf('task-1')).toEqual([
      {
        id: expect.any(String),
        number: 2,
        path: PATH,
        ...aboutLine('new', 86, '+      refresh_token: token.refresh,'),
        text: 'Take it from the store.',
      },
    ]);
  });

  it('keeps a note for the picked work item when it changed the line too', async () => {
    await mountBlock({picked: 1});

    await write(
      'refresh_token: token.refresh,',
      'Add a review note on line 86',
      'Take it from the store.',
    );

    expect(notesOf('task-1').map(n => n.number)).toEqual([1]);
  });

  it('keeps a note on a removed line with where it was, for the work item that removed it', async () => {
    await mountBlock();

    await write(
      "grant_type: 'refresh',",
      'Add a review note on line 85',
      'Why?',
    );

    expect(notesOf('task-1')).toMatchObject([
      {
        number: 1,
        ...aboutLine('old', 85, "-      grant_type: 'refresh',"),
      },
    ]);
  });

  it('keeps a note on a line no work item changed for none', async () => {
    await mountBlock();

    await write('// by hand', 'Add a review note on line 87', 'Drop this.');

    expect(notesOf('task-1').map(n => n.number)).toEqual([null]);
  });

  it('shows only this task’s notes on this file, to edit and delete', async () => {
    const note = {
      number: 1,
      path: PATH,
      ...aboutLine('new', 85, ''),
    };
    const {addNote} = useReview.getState();
    addNote('task-1', {...note, text: 'Here.'});
    addNote('task-1', {...note, path: 'src/index.ts', text: 'Other file.'});
    addNote('task-2', {...note, text: 'Other task.'});
    await mountBlock();
    const shown = block().getByRole('article', {name: 'Review note'});

    await expect
      .element(shown)
      .toHaveTextContent('Line 85 · draftEditDeleteHere.');
    await shown.getByRole('button', {name: 'Edit'}).click();
    await page.getByRole('textbox', {name: 'Review note'}).fill('Changed.');
    await page.getByRole('button', {name: 'Save note'}).click();
    await expect
      .element(shown)
      .toHaveTextContent('Line 85 · draftEditDeleteChanged.');
    await shown.getByRole('button', {name: 'Delete'}).click();

    await expect.element(shown).not.toBeInTheDocument();
    expect(notesOf('task-1').map(n => n.text)).toEqual(['Other file.']);
    expect(notesOf('task-2').map(n => n.text)).toEqual(['Other task.']);
  });

  it('only shows its notes when it can only be read', async () => {
    useReview.getState().addNote('task-1', {
      number: 1,
      path: PATH,
      ...aboutLine('new', 85, ''),
      text: 'Here.',
    });
    await mountBlock({readOnly: true});

    await expect
      .element(block().getByRole('article', {name: 'Review note'}))
      .toHaveTextContent('Line 85 · draftHere.');
    expect(
      block()
        .getByRole('button')
        .elements()
        .map(b => b.getAttribute('aria-label')),
    ).toEqual([PATH]);
  });

  it('takes notes on the lines it leaves out, and shows those again next time', async () => {
    const setup = (b: FakeBackend) => {
      b.blobs.set(
        '2222222',
        Array.from({length: 120}, (_, i) => `// line ${i + 1}`).join('\n'),
      );
    };
    const first = await mountBlock({}, setup);
    await block().getByRole('button', {name: 'Show more lines above'}).click();
    await write('// line 80', 'Add a review note on line 80', 'Drop this.');
    await first.screen.unmount();

    await mountBlock({}, setup);

    await expect.element(block().getByText('// line 80')).toBeVisible();
    await expect.element(block().getByText('Drop this.')).toBeVisible();
    expect(block().getByText('// line 79').elements()).toEqual([]);
    expect(notesOf('task-1')).toMatchObject([
      {
        number: null,
        path: PATH,
        ...aboutLine('new', 80, ' // line 80'),
        text: 'Drop this.',
      },
    ]);
  });

  it('keeps the drafts from before a note could be about several lines, about their one', async () => {
    const old = (number: number | null, side: string, line: number) => ({
      id: `${side}-${line}`,
      number,
      path: PATH,
      side,
      line,
      code: 'the line',
      text: `Kept, ${side} ${line}.`,
    });
    const folds = {'task-1': {[`whole:${PATH}`]: {fingerprint: 'v1'}}};
    localStorage.setItem(
      'tukod.review',
      JSON.stringify({
        state: {
          notes: {
            'task-1': [
              old(1, 'new', 86),
              old(1, 'old', 85),
              old(null, 'new', 84),
            ],
          },
          folds,
        },
        version: 0,
      }),
    );

    await useReview.persist.rehydrate();
    await mountBlock();

    expect(notesOf('task-1').map(n => [n.number, n.text, n.lines])).toEqual([
      [1, 'Kept, new 86.', ['+the line']],
      [1, 'Kept, old 85.', ['-the line']],
      [null, 'Kept, new 84.', [' the line']],
    ]);
    expect(
      block()
        .getByRole('article', {name: 'Review note'})
        .elements()
        .map(n => n.textContent),
    ).toEqual([
      'Line 84 · draftEditDeleteKept, new 84.',
      'Line 85 · draftEditDeleteKept, old 85.',
      'Line 86 · draftEditDeleteKept, new 86.',
    ]);
    expect(useReview.getState().folds).toEqual(folds);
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
