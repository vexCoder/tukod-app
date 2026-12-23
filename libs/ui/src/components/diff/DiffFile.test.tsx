import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {ChangesFiles} from './ChangesLayout';
import {DiffFile, type DiffFileProps} from './DiffFile';
import type {DiffFileData, DiffLineData} from './types';

const DONE = '#4cb782';
const FAILED = '#e5534b';
const AMBER = '#e4b64b';
const BLUE = '#4c8df6';
const ACCENT = '#e6e6e8';
const FAINT = '#5a5b61';
const FG_SOFT = '#c6c7cc';

/** `src/google-client.ts`, as git gave it: one hunk changing a grant type. */
const CLIENT: DiffFileData = {
  path: 'src/google-client.ts',
  status: 'modified',
  added: 2,
  removed: 1,
  hunks: [
    {
      header: '@@ -84,3 +84,4 @@ export class GoogleClient',
      lines: [
        {
          kind: 'context',
          text: '  async refresh(token: Token) {',
          oldNumber: 84,
          newNumber: 84,
        },
        {
          kind: 'remove',
          text: "      grant_type: 'refresh',",
          oldNumber: 85,
          newNumber: null,
        },
        {
          kind: 'add',
          text: "      grant_type: 'refresh_token',",
          oldNumber: null,
          newNumber: 85,
        },
        {
          kind: 'add',
          text: '      refresh_token: token.refresh,',
          oldNumber: null,
          newNumber: 86,
        },
        {kind: 'context', text: '    });', oldNumber: 86, newNumber: 87},
      ],
    },
  ],
};

function file(props: Partial<DiffFileProps> = {}) {
  return <DiffFile file={CLIENT} open onOpenChange={() => {}} {...props} />;
}

const block = (path = 'src/google-client.ts') =>
  page.getByRole('region', {name: path});
const header = (path = 'src/google-client.ts') =>
  block(path).getByRole('button', {name: path});
const line = (text: string) => page.getByText(text, {exact: false});
const rowOf = (text: string) => line(text).element().closest('[data-kind]')!;

describe('DiffFile', () => {
  it('heads the file with its status letter, path and counts', async () => {
    await render(file());

    await expect.element(header()).toHaveTextContent('Msrc/google-client.ts');
    await expect.poll(() => block().element().textContent).toContain('+2−1');
    const letter = block().element().querySelector('[data-letter]')!;
    expect(sameColor(styleOf(letter).color, AMBER)).toBe(true);
  });

  it('touches the file under it, with one line between their headers', async () => {
    await render(
      <ChangesFiles>
        {file({open: false})}
        {file({open: false, file: {...CLIENT, path: 'src/index.ts'}})}
      </ChangesFiles>,
    );

    const [first, second] = ['src/google-client.ts', 'src/index.ts'].map(path =>
      block(path).element().getBoundingClientRect(),
    );
    expect(second!.top - first!.bottom).toBe(0);
    const [one, two] = ['src/google-client.ts', 'src/index.ts'].map(path =>
      styleOf(header(path).element().parentElement!),
    );
    expect(one!.borderBottomWidth).toBe('1px');
    expect(two!.borderTopWidth).toBe('0px');
  });

  it('marks each kind of change by its letter and colour', async () => {
    const screen = await render(
      <>
        {(
          [
            ['added', 'A', DONE],
            ['deleted', 'D', FAILED],
            ['renamed', 'R', BLUE],
          ] as const
        ).map(([status]) => (
          <DiffFile
            key={status}
            file={{...CLIENT, path: `${status}.ts`, status}}
            open
            onOpenChange={() => {}}
          />
        ))}
      </>,
    );

    for (const [status, letter, colour] of [
      ['added', 'A', DONE],
      ['deleted', 'D', FAILED],
      ['renamed', 'R', BLUE],
    ] as const) {
      const mark = screen.container.querySelector(
        `[aria-label="${status}.ts"] [data-letter]`,
      )!;
      expect(mark.textContent).toBe(letter);
      expect(sameColor(styleOf(mark).color, colour)).toBe(true);
    }
  });

  it('says where a renamed file was', async () => {
    await render(
      file({
        file: {
          ...CLIENT,
          path: 'src/lib/google-client.ts',
          oldPath: 'src/google-client.ts',
          status: 'renamed',
        },
      }),
    );

    await expect
      .poll(() => block('src/lib/google-client.ts').element().textContent)
      .toContain('src/lib/google-client.tsfrom src/google-client.ts');
  });

  it('numbers each line, a removed one by the file before, the rest by the file after, and tints what changed', async () => {
    await render(file());

    expect(
      Array.from(block().element().querySelectorAll('[data-kind]'), row => [
        row.getAttribute('data-kind'),
        row.textContent,
      ]),
    ).toEqual([
      ['context', '84   async refresh(token: Token) {'],
      ['remove', "85−      grant_type: 'refresh',"],
      ['add', "85+      grant_type: 'refresh_token',"],
      ['add', '86+      refresh_token: token.refresh,'],
      ['context', '87     });'],
    ]);
    expect(
      sameColor(styleOf(rowOf("'refresh_token'")).backgroundColor, `${DONE}14`),
    ).toBe(true);
    expect(
      sameColor(styleOf(rowOf("'refresh',")).backgroundColor, `${FAILED}14`),
    ).toBe(true);
    await expect
      .element(page.getByText('@@ -84,3 +84,4 @@ export class GoogleClient'))
      .toBeVisible();
    expect(
      sameColor(
        styleOf(page.getByText(/^@@ -84/).element().parentElement!)
          .backgroundColor,
        '#ffffff06',
      ),
    ).toBe(true);
  });

  it('folds to its header by its chevron', async () => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    const screen = await render(file({onOpenChange}));

    await expect.element(header()).toHaveAttribute('aria-expanded', 'true');
    await header().click();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await screen.rerender(file({open: false, onOpenChange}));
    await expect.element(header()).toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(line("grant_type: 'refresh_token'"))
      .not.toBeInTheDocument();
    // Collapsed, it keeps its counts.
    await expect.poll(() => block().element().textContent).toContain('+2−1');
  });

  it('shows a big generated file folded, saying why, until asked for its diff', async () => {
    const onUnfold = vi.fn<() => void>();
    await render(
      file({
        file: {...CLIENT, path: 'pnpm-lock.yaml'},
        folded: {lines: 1612, generated: true},
        onUnfold,
      }),
    );

    const lock = block('pnpm-lock.yaml');
    await expect
      .element(lock.getByText('Folded: 1,612 changed lines, a generated file'))
      .toBeVisible();
    await expect
      .element(
        lock.getByText(
          'Big and generated files open folded, so the page stays quick.',
        ),
      )
      .toBeVisible();
    await expect
      .element(line("grant_type: 'refresh_token'"))
      .not.toBeInTheDocument();
    await lock.getByRole('button', {name: 'Show the diff'}).click();
    expect(onUnfold).toHaveBeenCalledOnce();
  });

  it('says a big file is folded for its size alone when no tool made it', async () => {
    await render(file({folded: {lines: 401, generated: false}}));

    await expect
      .element(block().getByText('Folded: 401 changed lines'))
      .toBeVisible();
    expect(block().element().textContent).not.toContain('a generated file');
  });

  it('says a binary file changed, with its sizes before and after, a new one’s after and a deleted one’s before', async () => {
    await render(
      <>
        <DiffFile
          file={{
            path: 'logo.png',
            status: 'modified',
            added: 0,
            removed: 0,
            binary: {oldSize: 18_637, newSize: 22_221},
            hunks: [],
          }}
          open
          onOpenChange={() => {}}
        />
        <DiffFile
          file={{
            path: 'new.png',
            status: 'added',
            added: 0,
            removed: 0,
            binary: {oldSize: null, newSize: 22_221},
            hunks: [],
          }}
          open
          onOpenChange={() => {}}
        />
        <DiffFile
          file={{
            path: 'gone.png',
            status: 'deleted',
            added: 0,
            removed: 0,
            binary: {oldSize: 18_637, newSize: null},
            hunks: [],
          }}
          open
          onOpenChange={() => {}}
        />
        <DiffFile
          file={{
            path: 'unknown.png',
            status: 'modified',
            added: 0,
            removed: 0,
            binary: {oldSize: null, newSize: null},
            hunks: [],
          }}
          open
          onOpenChange={() => {}}
        />
      </>,
    );

    await expect
      .element(block('logo.png').getByText('Binary file changed'))
      .toBeVisible();
    const sizes = block('logo.png').getByText('18.2 KB → 21.7 KB');
    await expect.element(sizes).toBeVisible();
    // Iosevka 12 text/faint, under Inter 13 text/secondary.
    expect(styleOf(sizes.element()).fontFamily).toContain('Iosevka');
    expect(styleOf(sizes.element()).fontSize).toBe('12px');
    expect(sameColor(styleOf(sizes.element()).color, FAINT)).toBe(true);
    const said = block('logo.png').getByText('Binary file changed').element();
    expect(styleOf(said).fontSize).toBe('13px');
    expect(styleOf(said).fontFamily).not.toContain('Iosevka');
    expect(sameColor(styleOf(said).color, FG_SOFT)).toBe(true);
    expect(block('new.png').element().textContent).toBe(
      'Anew.png+0−0Binary file changedNew · 21.7 KB',
    );
    expect(block('gone.png').element().textContent).toBe(
      'Dgone.png+0−0Binary file changedDeleted · 18.2 KB',
    );
    await expect
      .element(block('unknown.png').getByText('Binary file changed'))
      .toBeVisible();
    expect(
      block('unknown.png')
        .element()
        .textContent!.endsWith('Binary file changed'),
    ).toBe(true);
  });

  it('says when only a file’s mode changed', async () => {
    await render(
      file({
        file: {
          path: 'run.sh',
          status: 'modified',
          added: 0,
          removed: 0,
          mode: {from: '100644', to: '100755'},
          hunks: [],
        },
      }),
    );

    await expect
      .element(page.getByText('Only its mode changed: 100644 → 100755'))
      .toBeVisible();
  });

  it('says where a file ends without a newline', async () => {
    await render(
      file({
        file: {
          ...CLIENT,
          hunks: [
            {
              header: '@@ -1 +1 @@',
              lines: [
                {
                  kind: 'remove',
                  text: 'no newline',
                  oldNumber: 1,
                  newNumber: null,
                  noNewline: true,
                },
                {
                  kind: 'add',
                  text: 'no newline still',
                  oldNumber: null,
                  newNumber: 1,
                  noNewline: true,
                },
              ],
            },
          ],
        },
      }),
    );

    expect(
      Array.from(
        block().element().querySelectorAll('[data-kind], [data-no-newline]'),
        row => row.textContent,
      ),
    ).toEqual([
      '1−no newline',
      'No newline at end of file',
      '1+no newline still',
      'No newline at end of file',
    ]);
  });

  it('names the work items its changes come from, each picking its own', async () => {
    const pickW1 = vi.fn<() => void>();
    const pickW3 = vi.fn<() => void>();
    await render(
      file({
        owners: [
          {label: 'W1', color: 'blue', onPick: pickW1},
          {label: 'W3', color: 'pink', onPick: pickW3},
        ],
      }),
    );

    await block().getByRole('button', {name: 'W3'}).click();
    expect(pickW3).toHaveBeenCalledOnce();
    expect(pickW1).not.toHaveBeenCalled();
  });

  describe('its code', () => {
    /** The class whole, before and after: a comment opened long before the hunk ends in it. */
    const text = (type: string) =>
      [
        ...Array.from({length: 82}, () => ''),
        '/* It says const',
        '  async refresh(token: Token) {',
        `      grant_type: '${type}',`,
        '*/',
      ].join('\n');
    const roles = (row: Element) =>
      [...row.querySelectorAll('[data-role]')].map(
        s => `${s.getAttribute('data-role')}:${s.textContent}`,
      );

    it('is coloured as the file it is in reads, each side by its own', async () => {
      await render(
        file({
          text: {
            before: text('refresh').replace('/*', '//'),
            after: text('refresh_token'),
          },
        }),
      );

      // After, it is all in the comment; before, that was one line long.
      await expect
        .poll(() => roles(rowOf('async refresh(')))
        .toEqual(['comment:  async refresh(token: Token) {']);
      await expect
        .poll(() => roles(rowOf("'refresh',")))
        .toEqual(["string:'refresh'"]);
    });

    it('is plain while its text isn’t known, and in a language tukod doesn’t', async () => {
      const {rerender} = await render(file());
      expect(roles(block().element())).toEqual([]);

      await rerender(
        file({
          file: {...CLIENT, path: 'src/google-client.txt'},
          text: {before: text('refresh'), after: text('refresh_token')},
        }),
      );

      expect(roles(block('src/google-client.txt').element())).toEqual([]);
    });

    it('is quieter where nothing changed', async () => {
      await render(file());

      const shade = (text: string) =>
        styleOf(rowOf(text).lastElementChild!.firstElementChild!).opacity;
      expect(shade('async refresh(')).toBe('0.72');
      expect(shade('refresh_token: token.refresh,')).toBe('1');
    });

    it('brightens the words that changed in a removed line and the added one after it', async () => {
      await render(file());

      const changed = [...block().element().querySelectorAll('[data-changed]')];
      expect(changed.map(c => c.textContent)).toEqual(['_token']);
      expect(changed[0]!.closest('[data-kind]')).toBe(rowOf("'refresh_token'"));
    });

    it('is in the code’s font, or the one diffs have of their own', async () => {
      const root = document.documentElement;
      await render(file());
      const font = () => {
        const style = styleOf(rowOf('async refresh('));
        return [
          style.fontFamily.split(',')[0],
          style.fontSize,
          style.fontWeight,
        ];
      };
      expect(font()).toEqual(['Iosevka', '14px', '500']);

      root.style.setProperty('--code-size', '12px');
      expect(font()).toEqual(['Iosevka', '12px', '500']);
      root.style.setProperty('--diff-font', '"JetBrains Mono"');
      root.style.setProperty('--diff-size', '16px');
      root.style.setProperty('--diff-weight', '400');

      expect(font()).toEqual(['"JetBrains Mono"', '16px', '400']);
      root.removeAttribute('style');
    });
  });

  describe('tinted by work item', () => {
    /** The removed line is W1's, the first added one W3's, the second both's. */
    const OWNED: DiffFileData = {
      ...CLIENT,
      hunks: CLIENT.hunks.map(hunk => ({
        ...hunk,
        lines: hunk.lines.map(line => {
          if (line.kind === 'remove') return {...line, owners: [1]};
          if (line.newNumber === 85) return {...line, owners: [3]};
          if (line.newNumber === 86) return {...line, owners: [1, 3]};
          return line;
        }),
      })),
    };
    const colorOf = (number: number) => (number === 1 ? 'blue' : 'pink');
    const line = (text: string) =>
      page.getByText(text, {exact: true}).element().closest('[data-kind]')!;
    const removed = () => line("grant_type: 'refresh',");
    const added = () => line("grant_type: 'refresh_token',");
    const both = () => line('refresh_token: token.refresh,');
    const barOf = (element: Element) =>
      styleOf(element.querySelector('[data-tint]')!).backgroundImage;
    const BLUE_RGB = 'rgb(76, 141, 246)';
    const PINK_RGB = 'rgb(217, 87, 155)';

    it('gives a changed line the colour of the work item that changed it, deleted ones too, and both colours when two did', async () => {
      await render(file({file: OWNED, tint: {colorOf}}));

      expect(barOf(removed())).toContain(BLUE_RGB);
      expect(barOf(removed())).not.toContain(PINK_RGB);
      expect(barOf(added())).toContain(PINK_RGB);
      expect(barOf(added())).not.toContain(BLUE_RGB);
      expect(barOf(both())).toContain(BLUE_RGB);
      expect(barOf(both())).toContain(PINK_RGB);
      expect(both().getAttribute('title')).toBe('W1, W3');
      expect(
        line('async refresh(token: Token) {').querySelector('[data-tint]'),
      ).toBeNull();
    });

    it('keeps only the picked work item’s lines coloured, the other changes faded', async () => {
      await render(file({file: OWNED, tint: {colorOf, only: 1}}));

      expect(barOf(removed())).toContain(BLUE_RGB);
      expect(barOf(both())).toContain(BLUE_RGB);
      expect(added().querySelector('[data-tint]')).toBeNull();
      expect(styleOf(added()).opacity).toBe('0.4');
      expect(styleOf(removed()).opacity).toBe('1');
      expect(styleOf(line('async refresh(token: Token) {')).opacity).toBe('1');
    });
  });

  it('offers a note on a line while it is hovered, as an accent square at its start', async () => {
    await render(file({onAddNote: () => {}}));

    const add = page.getByRole('button', {
      name: 'Add a review note on line 86',
    });
    await expect.poll(() => styleOf(add.element()).opacity).toBe('0');
    await userEvent.hover(line('refresh_token: token.refresh'));

    await expect.poll(() => styleOf(add.element()).opacity).toBe('1');
    expect(styleOf(add.element()).backgroundColor).toBe(rgb(ACCENT));
    const square = add.element().getBoundingClientRect();
    const row = rowOf('refresh_token: token.refresh').getBoundingClientRect();
    expect([square.width, square.height]).toEqual([14, 14]);
    expect(square.left - row.left).toBe(1);
    // Halfway down the line.
    expect(square.top - row.top).toBe((row.height - 14) / 2);
  });

  it('takes no notes on its lines without a way to save them', async () => {
    await render(file());

    expect(
      page.getByRole('button', {name: /Add a review note/}).elements(),
    ).toEqual([]);
  });

  it('writes a note under the line and saves it with where it is and the line’s text', async () => {
    const onAddNote = vi.fn<NonNullable<DiffFileProps['onAddNote']>>();
    await render(file({onAddNote}));

    await page
      .getByRole('button', {name: 'Add a review note on line 85'})
      .first()
      .click({force: true});
    const editor = page.getByRole('textbox', {name: 'Review note'});
    await expect.element(editor).toHaveFocus();
    expect(
      sameColor(styleOf(editor.element().parentElement!).borderColor, ACCENT),
    ).toBe(true);
    await expect
      .element(page.getByText('A draft until you send your notes'))
      .toBeVisible();
    await userEvent.type(editor, '  Take it from the config.  ');
    await page.getByRole('button', {name: 'Save note'}).click();

    // Line 85 is both the removed line (before) and the added one (after):
    // the first + is the removed line's.
    expect(onAddNote).toHaveBeenCalledExactlyOnceWith(
      {side: 'old', line: 85, code: "      grant_type: 'refresh',"},
      'Take it from the config.',
    );
    await expect.element(editor).not.toBeInTheDocument();
  });

  it('saves a note with Ctrl+Enter, and drops it with Esc or Cancel, never saving a blank one', async () => {
    const onAddNote = vi.fn<NonNullable<DiffFileProps['onAddNote']>>();
    await render(file({onAddNote}));
    const add = page.getByRole('button', {
      name: 'Add a review note on line 86',
    });
    const editor = page.getByRole('textbox', {name: 'Review note'});

    await add.click({force: true});
    await userEvent.keyboard('Not this{Escape}');
    await expect.element(editor).not.toBeInTheDocument();
    await add.click({force: true});
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(editor).not.toBeInTheDocument();
    await add.click({force: true});
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await expect
      .element(page.getByRole('button', {name: 'Save note'}))
      .toBeDisabled();
    await userEvent.keyboard('Rename it.{Control>}{Enter}{/Control}');

    expect(onAddNote).toHaveBeenCalledExactlyOnceWith(
      {side: 'new', line: 86, code: '      refresh_token: token.refresh,'},
      'Rename it.',
    );
  });

  it('shows saved notes under their lines, counted on its header, to edit or delete', async () => {
    const onEditNote = vi.fn<NonNullable<DiffFileProps['onEditNote']>>();
    const onRemoveNote = vi.fn<NonNullable<DiffFileProps['onRemoveNote']>>();
    await render(
      file({
        onAddNote: () => {},
        onEditNote,
        onRemoveNote,
        notes: [
          {id: 'n1', side: 'new', line: 86, text: 'Keep the old name.'},
          {id: 'n2', side: 'old', line: 85, text: 'Why did this go?'},
        ],
      }),
    );

    await expect
      .element(block().getByLabelText('2 review notes'))
      .toHaveTextContent('2');
    const order = Array.from(
      block().element().querySelectorAll('[data-kind], article'),
      row =>
        row.tagName === 'ARTICLE'
          ? `note: ${row.querySelector('p')!.textContent}`
          : row.getAttribute('data-kind'),
    );
    expect(order).toEqual([
      'context',
      'remove',
      'note: Why did this go?',
      'add',
      'add',
      'note: Keep the old name.',
      'context',
    ]);
    const note = page.getByRole('article', {name: 'Review note'}).last();
    await expect
      .element(note)
      .toHaveTextContent('Youreview note · draftEditDeleteKeep the old name.');

    await note.getByRole('button', {name: 'Edit'}).click();
    const editor = page.getByRole('textbox', {name: 'Review note'});
    await expect.element(editor).toHaveValue('Keep the old name.');
    await userEvent.clear(editor);
    await userEvent.type(editor, 'Keep the new name.');
    await page.getByRole('button', {name: 'Save note'}).click();
    expect(onEditNote).toHaveBeenCalledExactlyOnceWith(
      'n1',
      'Keep the new name.',
    );

    await page
      .getByRole('article', {name: 'Review note'})
      .first()
      .getByRole('button', {name: 'Delete'})
      .click();
    expect(onRemoveNote).toHaveBeenCalledExactlyOnceWith('n2');
  });

  it('keeps a note whose line left the diff, at its end, saying where it was', async () => {
    await render(
      file({
        notes: [{id: 'n1', side: 'new', line: 120, text: 'Still needed?'}],
      }),
    );

    await expect
      .element(page.getByRole('article', {name: 'Review note'}))
      .toHaveTextContent(
        'Youreview note · draft· line 120, no longer in the diffStill needed?',
      );
  });

  it('flashes a hunk when its lines change, but not when it first shows', async () => {
    const screen = await render(file());
    const flashed = () =>
      screen.container.querySelectorAll('[data-flashed]').length;

    expect(flashed()).toBe(0);
    await screen.rerender(
      file({
        file: {
          ...CLIENT,
          hunks: [
            {
              ...CLIENT.hunks[0]!,
              lines: [
                ...CLIENT.hunks[0]!.lines,
                {
                  kind: 'add',
                  text: '      scope: SCOPE,',
                  oldNumber: null,
                  newNumber: 88,
                },
              ],
            },
          ],
        },
      }),
    );

    await expect.poll(flashed).toBe(1);
    // It fades back once, and is done.
    await expect.poll(flashed, {timeout: 4000}).toBe(0);
  });

  it('doesn’t flash when only more of the lines around its changes show', async () => {
    const [hunk] = CLIENT.hunks;
    const above: DiffLineData = {
      kind: 'context',
      text: 'export class GoogleClient {',
      oldNumber: 82,
      newNumber: 82,
    };
    const screen = await render(file());

    await screen.rerender(
      file({
        file: {
          ...CLIENT,
          hunks: [{...hunk!, lines: [above, ...hunk!.lines]}],
        },
      }),
    );

    await expect.element(block().getByText(above.text)).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.container.querySelectorAll('[data-flashed]').length).toBe(0);
  });

  describe('the lines it leaves out', () => {
    const [hunk] = CLIENT.hunks;
    const later = {
      header: '@@ -200 +201 @@',
      lines: [{kind: 'context', text: 'later', oldNumber: 200, newNumber: 201}],
    } as const;
    const buttons = () =>
      block()
        .getByRole('button', {name: /^Show more lines/})
        .elements();

    it('offers more above the first hunk, between two, and below the last, each by its place', async () => {
      const onShowMore = vi.fn<(at: number) => void>();
      await render(
        file({
          file: {
            ...CLIENT,
            hunks: [
              {...hunk!, hidden: 82},
              {...later, hidden: 9},
            ],
            hiddenBelow: 3,
          },
          onShowMore,
        }),
      );

      expect(buttons().map(b => b.getAttribute('title'))).toEqual([
        'Show more lines above',
        'Show more lines between',
        'Show more lines below',
      ]);
      await block()
        .getByRole('button', {name: 'Show more lines above'})
        .click();
      await block()
        .getByRole('button', {name: 'Show more lines between'})
        .click();
      block()
        .getByRole('button', {name: 'Show more lines below'})
        .element()
        .focus();
      await userEvent.keyboard('{Enter}');

      expect(onShowMore.mock.calls).toEqual([[0], [1], [2]]);
    });

    it('offers nothing where none are hidden, or it isn’t known', async () => {
      const onShowMore = vi.fn<(at: number) => void>();
      const {rerender} = await render(file({onShowMore}));
      expect(buttons()).toEqual([]);

      await rerender(
        file({
          file: {
            ...CLIENT,
            hunks: [
              {...hunk!, hidden: 0},
              {...later, hidden: 9},
            ],
            hiddenBelow: 0,
          },
          onShowMore,
        }),
      );

      expect(buttons().map(b => b.getAttribute('title'))).toEqual([
        'Show more lines between',
      ]);
    });
  });

  it('scrolls a long line sideways inside its hunk only', async () => {
    await page.viewport(600, 600);
    const long = `const url = '${'x'.repeat(300)}';`;
    await render(
      <div style={{width: 500}}>
        {file({
          file: {
            ...CLIENT,
            hunks: [
              {
                header: '@@ -1 +1 @@',
                lines: [
                  {kind: 'add', text: long, oldNumber: null, newNumber: 1},
                ],
              },
            ],
          },
        })}
      </div>,
    );

    const section = block().element();
    const scroller = section.querySelector('[data-hunk] > div')!;
    expect(section.scrollWidth).toBe(500);
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    expect(styleOf(scroller).overflowX).toBe('auto');
  });
});
