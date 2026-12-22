import {describe, expect, it} from 'vite-plus/test';
import {agent, node, TYPES, wire, workflow} from '../testing/fixtures';
import {
  blanksFor,
  blocksFor,
  blocksIn,
  CONTEXT_BLANKS,
  eventsBefore,
  firstWords,
  TASK_BLANKS,
  thenOf,
} from './blanks';

const whole = workflow({
  agents: [agent('build', {name: 'Build'})],
  nodes: [
    node('moved', 'task_moved'),
    node('finished', 'session_finished'),
    node('into', 'column_is'),
    node('test', 'test_cases_pass'),
    node('do', 'send', {agentId: 'build'}),
    node('lone', 'send', {agentId: 'build'}),
    node('column', 'send', {to: 'column', agentId: 'build'}),
    node('nobody', 'send'),
    node('items', 'do_work_items', {agentId: 'build'}),
    node('last', 'do_work_items', {agentId: 'build'}),
    node('then', 'move'),
  ],
  wires: [
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'test', 'true'),
    wire('w3', 'test', 'do', 'true'),
    wire('w4', 'finished', 'do'),
    wire('w5', 'do', 'then'),
    wire('w6', 'moved', 'items'),
    wire('w7', 'items', 'then'),
    wire('w8', 'items', 'column'),
  ],
});

describe('eventsBefore', () => {
  it('finds the events whose chains reach the node, through its conditions', () => {
    expect(eventsBefore('do', whole)).toEqual(['finished', 'moved']);
    expect(eventsBefore('lone', whole)).toEqual([]);
  });
});

describe('blanksFor', () => {
  it('offers a Send the task’s blanks, then each event’s before it, once each', () => {
    expect(blanksFor('do', whole, TYPES)).toEqual([
      'task.key',
      'task.title',
      'task.type',
      'task.slug',
      'project.key',
      'project.name',
      'reply',
      'agent',
      'from',
      'to',
      'by',
    ]);
    expect(blanksFor('lone', whole, TYPES)).toEqual([...TASK_BLANKS]);
  });

  it('offers Do work items the work item’s and the task’s, and no event’s', () => {
    expect(blanksFor('items', whole, TYPES)).toEqual([
      'item.number',
      'item.title',
      'item.description',
      'item.slug',
      ...TASK_BLANKS,
    ]);
  });
});

describe('blocksFor', () => {
  it('offers {item} only on Do work items, the one with a work item', () => {
    expect(blocksFor({type: 'do_work_items'})).toEqual([
      'project',
      'rules',
      'task',
      'item',
    ]);
    expect(blocksFor({type: 'send'})).toEqual(['project', 'rules', 'task']);
  });
});

describe('thenOf', () => {
  it('says the task stays at a Send nothing is wired after', () => {
    expect(thenOf('lone', whole, TYPES)).toBe(
      'Nothing is wired after this Send: the task stays where it is while Build works.',
    );
  });

  it('says where it goes on to when something is wired after', () => {
    expect(thenOf('do', whole, TYPES)).toBe(
      'The task goes on along its arrow to Move, while Build works.',
    );
  });

  it('says the column’s agent works for a Send to it, and its agent for one with none', () => {
    expect(thenOf('column', whole, TYPES)).toBe(
      "Nothing is wired after this Send: the task stays where it is while the column's agent works.",
    );
    expect(thenOf('nobody', whole, TYPES)).toBe(
      'Nothing is wired after this Send: the task stays where it is while its agent works.',
    );
  });

  it('says the task goes on from Do work items only once they are all done', () => {
    expect(thenOf('items', whole, TYPES)).toBe(
      'Once all its work items are done, the task goes on along its arrow to Move and Send.',
    );
    expect(thenOf('last', whole, TYPES)).toBe(
      'Nothing is wired after it: once its work items are done, the task stays where it is.',
    );
  });
});

describe('CONTEXT_BLANKS', () => {
  it('names the four blocks, as the runner fills them', () => {
    expect(CONTEXT_BLANKS).toEqual(['project', 'rules', 'task', 'item']);
  });
});

describe('blocksIn', () => {
  it('finds the blocks a message carries, in the blocks’ order, and no blanks', () => {
    expect(blocksIn('{item} then {project}, {item.title}')).toEqual([
      'project',
      'item',
    ]);
    expect(blocksIn('Do {item.number}.')).toEqual([]);
  });
});

describe('firstWords', () => {
  it('skips the lines that are only blocks', () => {
    expect(
      firstWords('{project}\n\n{rules} {task}\n{item}\n\nDo it.\nThen stop.'),
    ).toBe('Do it.');
  });

  it('keeps a block that is part of a line, and has nothing for blocks alone', () => {
    expect(firstWords('Look at {item} now.')).toBe('Look at {item} now.');
    expect(firstWords('{project}\n\n{item}')).toBeNull();
    expect(firstWords('')).toBeNull();
  });
});
