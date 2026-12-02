import {describe, expect, it} from 'vite-plus/test';
import {agent, node, TYPES, wire, workflow} from '../testing/fixtures';
import {
  blanksFor,
  blocksIn,
  CONTEXT_BLANKS,
  eventsBefore,
  firstWords,
  ITEM_BLANKS,
  thenOf,
} from './blanks';

const whole = workflow({
  agents: [
    agent('build', {name: 'Build', instructions: '  You build work items.  '}),
  ],
  nodes: [
    node('moved', 'item_moved'),
    node('finished', 'session_finished'),
    node('into', 'column_is'),
    node('test', 'test_cases_pass'),
    node('do', 'send', {agentId: 'build'}),
    node('lone', 'send', {agentId: 'build'}),
    node('then', 'move'),
  ],
  wires: [
    wire('w1', 'moved', 'into'),
    wire('w2', 'into', 'test', 'true'),
    wire('w3', 'test', 'do', 'true'),
    wire('w4', 'finished', 'do'),
    wire('w5', 'do', 'then'),
  ],
});

describe('eventsBefore', () => {
  it('finds the events whose chains reach the node, through its conditions', () => {
    expect(eventsBefore('do', whole)).toEqual(['finished', 'moved']);
    expect(eventsBefore('lone', whole)).toEqual([]);
  });
});

describe('blanksFor', () => {
  it('offers the work item’s blanks, then each event’s before the Send, once each', () => {
    expect(blanksFor('do', whole, TYPES)).toEqual([
      ...ITEM_BLANKS,
      'reply',
      'note',
      'agent',
      'from',
      'to',
      'by',
    ]);
    expect(blanksFor('lone', whole, TYPES)).toEqual([...ITEM_BLANKS]);
  });
});

describe('thenOf', () => {
  it('says the followed item waits at a Send nothing is wired after, until its agent finishes', () => {
    expect(thenOf('lone', whole, TYPES, 2)).toBe(
      'The item goes on along its arrow; nothing is wired after this Send, so W2 waits here until Build finishes.',
    );
  });

  it('says the item waits there when none is followed', () => {
    expect(thenOf('lone', whole, TYPES, null)).toBe(
      'The item goes on along its arrow; nothing is wired after this Send, so the item waits here until Build finishes.',
    );
  });

  it('says where it goes on to when something is wired after', () => {
    expect(thenOf('do', whole, TYPES, null)).toBe(
      'The item goes on along its arrow to Move, while Build works.',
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
