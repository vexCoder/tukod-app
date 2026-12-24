import {describe, expect, it} from 'vite-plus/test';
import {
  agentInstructions,
  type AgentScopeText,
  chatInstructions,
} from './built-in';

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
    task: {
      key: 'TUK-12',
      title: 'Sessions',
      folder: '/wt/TUK-12',
      scratch: '/scratch/TUK-12',
    },
    columns: [column('In progress')],
    column: 'In progress',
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

  it("say where what is only made to try something goes: the task's scratch folder, not its own", () => {
    expect(
      section(told(), 'Your folder')?.find(line => line.includes('/scratch')),
    ).toMatch(
      /^- What you make only to try or test something, .* goes in \/scratch\/TUK-12, not in your folder\. .*deleted with the task\./,
    );
  });

  it('say how to read the comments the person leaves on lines of the changes, and mark them done', () => {
    expect(
      section(told(), 'The person')?.find(line => line.includes('#C1')),
    ).toMatch(/read them with list_comments, .* finish_comment\./);
  });

  it("say what wins: the person, the project's rules, the task, the agent's instructions, then the message", () => {
    const [, ...order] = section(told(), 'What wins') ?? [];

    expect(order).toEqual([
      '1. What the person says: their comments and answers.',
      "2. The project's rules.",
      '3. The task: its overview, scope and work items.',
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
      '- Done: Tasks end here. Nothing is cleaned up: the task and its folder stay until the person archives or deletes it. Only once all its work items are done.',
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

  it('say where the task is, and to do a change that is asked for wherever that is', () => {
    const text = told({column: 'Review'});

    expect(section(text, 'The board')).toContain(
      '- The task is in "Review" now. You are told when that changes.',
    );
    const person = section(text, 'The person')?.join('\n');
    expect(person).toContain(
      'if doing work items is your job, do it in its turn, whatever column the task is in.',
    );
    expect(person).toContain(
      'the work items it is about are to do again: do them, and leave the task in its column.',
    );
  });

  it('still say where it is with no columns', () => {
    const text = told({columns: [], column: null});

    expect(section(text, 'The board')?.[0]).toBe(
      '- The task is in "no column" now. You are told when that changes.',
    );
  });
});

describe('what every agent is told alike', () => {
  it('is that everything is local, and to ask before it connects to anything outside, in a chat as on a task', () => {
    const rule = section(told(), 'Databases and services');

    expect(rule?.join('\n')).toContain(
      'To use one, ask first with ask_question',
    );
    expect(rule?.[0]).toMatch(/^- Everything is local: /);
    expect(rule?.join('\n')).toContain(
      'Ask before you connect to anything outside it, only to read too.',
    );
    expect(
      section(chatInstructions('tukod'), 'Databases and services'),
    ).toEqual(rule);
  });
});

it("tells a task's agent to fill in the scope before it changes code, and to stay in it", () => {
  const lines = section(told(), 'Scope') ?? [];

  expect(lines[0]).toContain(
    'Before you change any code, read what is there, and fill it in with update_task',
  );
  expect(lines[0]).toContain(
    'Each row has a number, like S2, that stays with it: give it back with the row when you change the scope.',
  );
  expect(lines).toContain(
    '- For each row of medium or high impact, add a test case that checks what could break, with add_test_case.',
  );
  expect(lines).toContain(
    '- Change only what is in the scope, and the tests for it. If you need another place, ask first with ask_question, and add its row once they say yes.',
  );
});

it("tells a task's agent how a part of the task is named", () => {
  expect(section(told(), 'The person')).toContain(
    '- They may name a part of the task by its number after a #, like #S1, #Q2, #G1, #W3 or #M1, or a part of another task, like #TUK-9-S1: get_task shows what each one is. Name them so too in your replies, the overview and the scope: they show as links.',
  );
});

it("tells a task's agent to pick an env with use_env, and the chat which to give a task", () => {
  expect(section(told(), 'Your folder')?.join('\n')).toContain(
    "use use_env rather than copying them from the project's own folder.",
  );
  expect(chatInstructions('tukod')).toContain(
    'the env it should have if the project has more than its own .env: list_envs shows them.',
  );
});

describe('where the chat ends and a task begins', () => {
  it('is said on both sides: the chat plans and passes on, the agent does the task', () => {
    const chat = chatInstructions('tukod');

    expect(chat).toContain('You never change code.');
    expect(chat).toContain('pass it on with comment_on_task');
    expect(section(told(), 'You and the chat')?.join('\n')).toContain(
      'What is inside this task is yours alone',
    );
  });

  it('say to put what must not be missed in a callout, as the chat is told too', () => {
    const line = expect.stringMatching(
      /callout: `> \[!WARNING\]`.*At most one or two a message\.$/,
    );

    expect(section(told(), 'The person')).toContainEqual(line);
    expect(chatInstructions('tukod').split('\n')).toContainEqual(line);
  });
});
