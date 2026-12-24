import {describe, expect, it} from 'vite-plus/test';
import type {CodeComment} from './code-comment.service';
import {describeComments} from './code-comment.tools';

const comment = (
  number: number,
  changes: Partial<CodeComment> = {},
): CodeComment => ({
  id: `c${number}`,
  taskId: 't1',
  number,
  item: null,
  path: 'src/a.ts',
  place: {
    from: {side: 'new', line: 5},
    to: {side: 'new', line: 5},
    numbers: {from: 5, to: 5},
    lines: ['+const a = 1;'],
  },
  text: `Comment ${number}.`,
  askedAt: null,
  doneAt: null,
  outcome: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...changes,
});

const told = (comments: CodeComment[], all?: boolean) =>
  describeComments(
    {listComments: id => Promise.resolve(id === 't1' ? comments : [])},
    't1',
    {all},
  );

const done = {doneAt: new Date(0), outcome: 'Renamed it.'};

describe('describeComments', () => {
  it('says each open one: its number, file, lines and work item, what the person says, and the code', async () => {
    expect(
      await told([
        comment(1, {
          item: 2,
          path: 'src/b.ts',
          place: {
            from: {side: 'old', line: 4},
            to: {side: 'new', line: 6},
            numbers: {from: 5, to: 6},
            lines: ['-old', '+new', '+newer'],
          },
          text: 'Double check performance',
        }),
        comment(2, done),
        comment(3),
      ]),
    ).toBe(
      [
        'C1, on src/b.ts, lines 5 to 6, changed by W2:',
        'Double check performance',
        '```diff',
        '-old',
        '+new',
        '+newer',
        '```',
        '',
        'C3, on src/a.ts, line 5:',
        'Comment 3.',
        '```diff',
        '+const a = 1;',
        '```',
      ].join('\n'),
    );
  });

  it('gives the done ones too when all are asked for, with what was done', async () => {
    const text = await told([comment(1, done), comment(2)], true);

    expect(text).toContain('```\nDone: Renamed it.\n\nC2, on');
    expect(text.endsWith('+const a = 1;\n```')).toBe(true);
  });

  it('says when lines were removed, and fences code that has a fence of its own with a longer one', async () => {
    const text = await told([
      comment(1, {
        place: {
          from: {side: 'old', line: 4},
          to: {side: 'old', line: 4},
          numbers: {from: 4, to: 4},
          lines: ['-```ts'],
        },
      }),
    ]);

    expect(text).toBe(
      'C1, on src/a.ts, line 4 (removed):\nComment 1.\n````diff\n-```ts\n````',
    );
  });

  it('says when there are none, or none open', async () => {
    expect(await told([])).toBe(
      'The person has left no comments on the changes.',
    );
    expect(await told([comment(1, done)])).toBe('None are open: C1 is done.');
    expect(await told([comment(1, done), comment(2, done)])).toBe(
      'None are open: C1, C2 are done.',
    );
  });
});
