import {describe, expect, it} from 'vite-plus/test';
import type {Transition, WorkflowAction} from '@/lib/api';
import {
  actionOf,
  actionText,
  actionTypesFor,
  checksIn,
  fieldsOf,
  FILL_INS,
  marksOf,
  promptHint,
  TRIGGERS,
  wayOutHint,
} from './actions';

const transition = (edit: Partial<Transition> = {}): Transition => ({
  id: 't1',
  workflowId: 'wf1',
  fromColumnId: 'doing',
  toColumnId: 'review',
  name: 'Finish',
  trigger: 'manual',
  prompt: '',
  formLabel: null,
  before: [],
  after: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...edit,
});

describe('where each action goes', () => {
  it('offers checks only where a move can still be stopped, and only checks before a transition', () => {
    expect(actionTypesFor('onEnter')).toEqual(['approve', 'send_prompt']);
    expect(actionTypesFor('after')).toEqual(['approve', 'send_prompt']);
    expect(actionTypesFor('onLeave')).toEqual([
      'run_check',
      'test_cases_passed',
      'questions_answered',
      'approve',
      'send_prompt',
    ]);
    expect(actionTypesFor('before')).toEqual([
      'run_check',
      'test_cases_passed',
      'questions_answered',
    ]);
  });

  it('says what each one takes besides its type', () => {
    expect(fieldsOf('send_prompt')).toEqual(['text']);
    expect(fieldsOf('run_check')).toEqual(['command']);
    for (const type of [
      'approve',
      'test_cases_passed',
      'questions_answered',
    ] as const) {
      expect(fieldsOf(type)).toEqual([]);
    }
  });

  it('lists the fill-ins a command or prompt can use, as the API names them', () => {
    expect(FILL_INS.join(' ')).toBe(
      '{project.key} {project.base} {task.key} {task.type} {task.title} {task.slug} {item.number} {item.title} {item.slug} {counter}',
    );
  });
});

describe('actionOf', () => {
  it('makes each one from what was typed, trimmed', () => {
    expect(
      actionOf('send_prompt', {
        text: ' Name your branch {task.type}/ivan-{counter}-{task.slug}. ',
      }),
    ).toEqual({
      type: 'send_prompt',
      text: 'Name your branch {task.type}/ivan-{counter}-{task.slug}.',
    });
    expect(actionOf('run_check', {command: ' vp test '})).toEqual({
      type: 'run_check',
      command: 'vp test',
    });
    expect(actionOf('approve', {text: 'ignored'})).toEqual({type: 'approve'});
    expect(actionOf('test_cases_passed')).toEqual({type: 'test_cases_passed'});
  });

  it('makes none while what to tell the agent is blank, but a check runs nothing without a command', () => {
    expect(actionOf('send_prompt', {text: '  '})).toBeNull();
    expect(actionOf('send_prompt', {})).toBeNull();
    expect(actionOf('run_check', {command: ' '})).toEqual({
      type: 'run_check',
      command: null,
    });
  });
});

describe('actionText', () => {
  it('reads each one on one line', () => {
    const actions: WorkflowAction[] = [
      {type: 'approve'},
      {type: 'send_prompt', text: 'Read it'},
      {type: 'run_check', command: null},
      {type: 'run_check', command: 'vp test'},
      {type: 'test_cases_passed'},
      {type: 'questions_answered'},
    ];

    expect(actions.map(actionText)).toEqual([
      'Approve',
      'Tell the agent: Read it',
      'Run a check, with no command yet',
      'Run vp test',
      'Its test cases passed',
      'Its questions are answered',
    ]);
  });
});

describe('checksIn', () => {
  it('counts the checks, not what tells or approves', () => {
    expect(
      checksIn([
        {type: 'run_check', command: null},
        {type: 'approve'},
        {type: 'test_cases_passed'},
        {type: 'send_prompt', text: 'Go'},
        {type: 'questions_answered'},
      ]),
    ).toBe(3);
  });
});

describe('how a transition shows', () => {
  it('names who moves a work item along it', () => {
    expect(TRIGGERS).toEqual({
      manual: 'You',
      agent_finished: 'Claude Code finishing',
      auto: 'Itself',
    });
  });

  it('marks its checks, the approval it gives, and what it asks, as the design’s pills do', () => {
    expect(
      marksOf(transition({before: [{type: 'run_check', command: null}]})),
    ).toEqual([{kind: 'checks', text: '1 check'}]);
    expect(marksOf(transition({after: [{type: 'approve'}]}))).toEqual([
      {kind: 'approves', text: 'approves'},
    ]);
    expect(marksOf(transition({formLabel: 'What to fix'}))).toEqual([
      {kind: 'asks', text: 'What to fix'},
    ]);
    expect(
      marksOf(
        transition({
          before: [{type: 'test_cases_passed'}, {type: 'questions_answered'}],
          after: [{type: 'send_prompt', text: 'Go'}],
        }),
      ),
    ).toEqual([{kind: 'checks', text: '2 checks'}]);
    expect(marksOf(transition())).toEqual([]);
  });

  it('says when a work item goes along it, after its checks', () => {
    expect(
      wayOutHint(
        transition({
          trigger: 'agent_finished',
          before: [{type: 'run_check', command: null}],
        }),
      ),
    ).toBe('when Claude Code finishes, after 1 check');
    expect(wayOutHint(transition())).toBe('when you move it');
    expect(
      wayOutHint(
        transition({
          trigger: 'auto',
          before: [
            {type: 'run_check', command: 'a'},
            {type: 'run_check', command: 'b'},
          ],
        }),
      ),
    ).toBe('at once, after 2 checks');
  });

  it('says its prompt goes to the column it leads to, when a work item comes back or comes this way', () => {
    expect(promptHint({position: 2}, {name: 'In progress', position: 1})).toBe(
      'Added to In progress’s prompt when a work item comes back this way',
    );
    expect(promptHint({position: 1}, {name: 'Review', position: 2})).toBe(
      'Added to Review’s prompt when a work item comes this way',
    );
  });
});
