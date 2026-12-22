import {describe, expect, it} from 'vite-plus/test';
import {agent, node, TYPES, wire, workflow} from '../testing/fixtures';
import {
  blanksFor,
  eventsBefore,
  firstWords,
  INSTRUCTION_BLOCKS,
  NEW_AGENT_INSTRUCTIONS,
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
    node('nobody', 'send'),
    node('both', 'send', {agentId: 'build'}),
    node('then', 'move'),
    node('moving', 'before_task_moved'),
    node('left', 'work_items_done'),
    node('block', 'refuse'),
  ],
  wires: [
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'test', 'yes'),
    wire('w3', 'test', 'do', 'no'),
    wire('w4', 'finished', 'do'),
    wire('w5', 'do', 'then'),
    wire('w6', 'both', 'then'),
    wire('w7', 'both', 'lone'),
    wire('w8', 'moving', 'left'),
    wire('w9', 'left', 'block', 'no'),
  ],
});

describe('eventsBefore', () => {
  it('finds the events whose chains reach the node, through its checks', () => {
    expect(eventsBefore('do', whole)).toEqual(['finished', 'moved']);
    expect(eventsBefore('nobody', whole)).toEqual([]);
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
    expect(blanksFor('nobody', whole, TYPES)).toEqual([...TASK_BLANKS]);
  });

  it('offers a Block the move which work items are left', () => {
    expect(blanksFor('block', whole, TYPES)).toEqual([
      ...TASK_BLANKS,
      'from',
      'to',
      'by',
      'left',
    ]);
  });
});

describe('thenOf', () => {
  it('says the task stays at a Send nothing is wired after', () => {
    expect(thenOf('lone', whole, TYPES)).toBe(
      'Nothing is wired after this Send: the task stays where it is while Build works.',
    );
    expect(thenOf('nobody', whole, TYPES)).toBe(
      'Nothing is wired after this Send: the task stays where it is while its agent works.',
    );
  });

  it('says where it goes on to when something is wired after', () => {
    expect(thenOf('do', whole, TYPES)).toBe(
      'The task goes on along its arrow to Move, while Build works.',
    );
    expect(thenOf('both', whole, TYPES)).toBe(
      'The task goes on along its arrow to Move and Send, while Build works.',
    );
  });
});

describe('an agent’s instructions', () => {
  it('can have four blocks, and a new agent’s start with all of them', () => {
    expect(INSTRUCTION_BLOCKS).toEqual(['tukod', 'project', 'rules', 'task']);
    expect(NEW_AGENT_INSTRUCTIONS).toBe(
      '{tukod}\n\n{project}\n\n{rules}\n\n{task}',
    );
  });
});

describe('firstWords', () => {
  it('is the first line with anything in it, trimmed', () => {
    expect(firstWords('\n  \n  Look at {task.key}. \nThen stop.')).toBe(
      'Look at {task.key}.',
    );
  });

  it('is none for a blank message', () => {
    expect(firstWords('')).toBeNull();
    expect(firstWords(' \n ')).toBeNull();
  });
});
