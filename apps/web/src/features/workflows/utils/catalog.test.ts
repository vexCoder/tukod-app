import {ArrowRightLeft, Ban, Eraser, Send, Split, Zap} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {node, TYPES} from '../testing/fixtures';
import {descriptionOf, iconOf, labelOf, paletteOf} from './catalog';

describe('iconOf', () => {
  it('gives events zap, checks split, and each action its own', () => {
    expect(
      [
        ['task_moved', 'event'],
        ['session_finished', 'event'],
        ['column_is', 'condition'],
        ['has_tag', 'condition'],
        ['send', 'action'],
        ['move', 'action'],
        ['refuse', 'action'],
        ['clear_session', 'action'],
      ].map(([type, kind]) => iconOf(type!, kind as 'event')),
    ).toEqual([Zap, Zap, Split, Split, Send, ArrowRightLeft, Ban, Eraser]);
  });
});

describe('labelOf', () => {
  it('names a node by its type’s label, or by its type when the catalog has none', () => {
    expect(labelOf(node('n', 'task_moved'), TYPES)).toBe('Task moved');
    expect(labelOf({type: 'gone'}, TYPES)).toBe('gone');
  });
});

describe('paletteOf', () => {
  it('groups the nodes by kind in the catalog’s order', () => {
    const groups = paletteOf(TYPES);

    expect(groups.map(g => [g.name, g.note])).toEqual([
      ['Events', 'start a run, send out the task'],
      ['Checks', 'task in, out on yes or no'],
      ['Actions', 'tell an agent, move, block'],
    ]);
    expect(groups.map(g => g.nodes.map(n => n.type))).toEqual([
      [
        'task_created',
        'before_task_moved',
        'task_moved',
        'session_finished',
        'session_stuck',
        'question_asked',
        'comment_added',
      ],
      [
        'column_is',
        'moved_by',
        'agent_is',
        'task_is',
        'work_items_done',
        'test_cases_pass',
        'has_tag',
        'touches_files',
        'column_has_room',
      ],
      ['send', 'move', 'refuse', 'clear_session'],
    ]);
    expect(groups[2]!.nodes.map(n => [n.label, n.icon])).toEqual([
      ['Send', Send],
      ['Move', ArrowRightLeft],
      ['Block the move', Ban],
      ['Start a new conversation', Eraser],
    ]);
  });
});

describe('the nodes’ names', () => {
  it('says what happened for an event, and asks for a check', () => {
    const [events, checks] = paletteOf(TYPES);

    expect(events!.nodes.map(n => n.label)).toEqual([
      'Task created',
      'Before task moved',
      'Task moved',
      'Agent finished',
      'Agent failed',
      'Agent asked you something',
      'Comment added',
    ]);
    expect(checks!.nodes.filter(n => !n.label.endsWith('?'))).toEqual([]);
  });
});

describe('paletteOf with part of a catalog', () => {
  it('leaves out a kind that has no nodes', () => {
    expect(
      paletteOf(TYPES.filter(t => t.kind !== 'condition')).map(g => g.kind),
    ).toEqual(['event', 'action']);
  });
});

describe('descriptionOf', () => {
  it('says what Start a new conversation does in the design’s words, and any other type in the catalog’s', () => {
    expect(descriptionOf(TYPES, 'clear_session')).toBe(
      "Ends an agent's conversation, so the next message to it starts a new one. What it said stays in the task's activity.",
    );
    expect(descriptionOf(TYPES, 'refuse')).toBe(
      'Stops the move about to happen, saying why. Only after Before task moved.',
    );
    expect(descriptionOf(TYPES, 'gone')).toBe('');
  });
});
