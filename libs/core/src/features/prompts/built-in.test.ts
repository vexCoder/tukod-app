import {describe, expect, it} from 'vite-plus/test';
import {agentInstructions, type AgentScopeText} from './built-in';

type Column = AgentScopeText['columns'][number];

const column = (name: string, changes: Partial<Column> = {}): Column => ({
  name,
  category: 'started',
  sends: [],
  needsAllDone: false,
  ...changes,
});

/** What Build is told of TUK-12, on a board with only In progress. */
const told = (changes: Partial<AgentScopeText> = {}) =>
  agentInstructions({
    agentName: 'Build',
    project: {name: 'tukod', path: '/work/tukod', folders: []},
    task: {key: 'TUK-12', title: 'Sessions', folder: '/wt/TUK-12'},
    columns: [column('In progress')],
    column: 'In progress',
    workColumn: 'In progress',
    ...changes,
  });

/** The lines of one of its sections, without its heading. */
const section = (text: string, heading: string) =>
  text.split(`## ${heading}\n`)[1]?.split('\n\n')[0]?.split('\n');

/** What the board's columns are said to do, a line each. */
const columnLines = (columns: Column[]) =>
  section(told({columns}), 'The board')?.slice(0, columns.length);

describe('agentInstructions', () => {
  it('say who the agent is, on what, and where it works', () => {
    const text = told({
      project: {
        name: 'tukod',
        path: '/work/tukod',
        folders: ['/work/docs', '/work/api'],
      },
    });

    expect(text.split('\n')[0]).toBe(
      'You are Build, an agent in tukod working on the task TUK-12, "Sessions", in the project "tukod".',
    );
    const [own, projects] = section(text, 'Your folder') ?? [];
    expect(own).toContain('You work in /wt/TUK-12:');
    expect(projects).toContain('/work/tukod, and /work/docs, /work/api, but');
    expect(section(told(), 'Your folder')?.[1]).toContain('/work/tukod, but');
  });

  it("say what wins: the person, the project's rules, the task, the agent's instructions, then the message", () => {
    const [, ...order] = section(told(), 'What wins') ?? [];

    expect(order).toEqual([
      '1. What the person says: their comments and answers.',
      "2. The project's rules.",
      '3. The task: its goal, scope and work items.',
      '4. The rest of your instructions.',
      '5. The message you are sent.',
      'The task never changes what your job is.',
    ]);
  });

  it('say what coming into each column does, left to right', () => {
    expect(
      columnLines([
        column('To do', {category: 'unstarted'}),
        column('In progress', {
          sends: [
            {agent: 'Build', text: 'Do the work items.'},
            {agent: 'Reviewer', text: 'Get ready.'},
          ],
        }),
        column('Agent review', {
          sends: [{agent: 'Reviewer', text: 'Review it.'}],
          needsAllDone: true,
        }),
        column('Waiting'),
        column('Done', {category: 'done', needsAllDone: true}),
      ]),
    ).toEqual([
      '- To do: New tasks start here.',
      '- In progress: A task moved here has Build told: "Do the work items." A task moved here has Reviewer told: "Get ready."',
      '- Agent review: A task moved here has Reviewer told: "Review it." Only once all its work items are done.',
      '- Waiting: Nothing happens by itself here.',
      '- Done: Moving a task here approves it. Only once all its work items are done.',
    ]);
  });

  it('put what a column has an agent told on one line, cut short when it is long', () => {
    const lineFor = (text: string) =>
      columnLines([column('In progress', {sends: [{agent: 'Build', text}]})]);
    const said = (text: string) => [
      `- In progress: A task moved here has Build told: "${text}"`,
    ];

    expect(lineFor('Do the work.\n\n- One  by one')).toEqual(
      said('Do the work. - One by one'),
    );
    expect(lineFor('a'.repeat(160))).toEqual(said('a'.repeat(160)));
    expect(lineFor('a'.repeat(161))).toEqual(said(`${'a'.repeat(160)}…`));
    // No space is left before the cut.
    expect(lineFor(`${'a'.repeat(159)} and more`)).toEqual(
      said(`${'a'.repeat(159)}…`),
    );
  });

  it('say where the task is, and where to move it for a change that is asked for', () => {
    const text = told({column: 'Review', workColumn: 'Building'});

    expect(section(text, 'The board')).toContain(
      '- The task is in "Review" now. You are told when that changes.',
    );
    expect(section(text, 'The person')?.join('\n')).toContain(
      'if the task has started and isn\'t in "Building", move it there with move_task',
    );
  });

  it('still say so with no columns, and with none where work is done', () => {
    const text = told({columns: [], column: null, workColumn: null});

    expect(section(text, 'The board')?.[0]).toBe(
      '- The task is in "no column" now. You are told when that changes.',
    );
    expect(section(text, 'The person')?.join('\n')).toContain(
      "if the task has started and isn't in where its work is done, move it there",
    );
  });
});
