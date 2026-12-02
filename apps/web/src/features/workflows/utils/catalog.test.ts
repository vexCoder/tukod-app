import {
  ArrowRightLeft,
  Ban,
  Eraser,
  Flag,
  Play,
  Send,
  Split,
  Zap,
} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {node, TYPES} from '../testing/fixtures';
import {descriptionOf, iconOf, labelOf, paletteOf} from './catalog';

describe('iconOf', () => {
  it('gives Start play, End flag, other events zap, conditions split, and each action its own', () => {
    expect(
      [
        ['start', 'event'],
        ['end', 'event'],
        ['item_moved', 'event'],
        ['session_finished', 'event'],
        ['column_is', 'condition'],
        ['has_tag', 'condition'],
        ['send', 'action'],
        ['move', 'action'],
        ['refuse', 'action'],
        ['clear_session', 'action'],
      ].map(([type, kind]) => iconOf(type!, kind as 'event')),
    ).toEqual([
      Play,
      Flag,
      Zap,
      Zap,
      Split,
      Split,
      Send,
      ArrowRightLeft,
      Ban,
      Eraser,
    ]);
  });
});

describe('labelOf', () => {
  it('names a node by its type’s label, or by its type when the catalog has none', () => {
    expect(labelOf(node('n', 'item_moved'), TYPES)).toBe('On item moved');
    expect(labelOf({type: 'gone'}, TYPES)).toBe('gone');
  });
});

describe('paletteOf', () => {
  it('groups the nodes by kind in the catalog’s order, leaving out Start and End', () => {
    const groups = paletteOf(TYPES);

    expect(groups.map(g => [g.name, g.note])).toEqual([
      ['Events', 'start a run, send out the item'],
      ['Conditions', 'item in, out on true or false'],
      ['Actions', 'tell an agent, move, refuse, clear'],
    ]);
    expect(groups.map(g => g.nodes.map(n => n.type))).toEqual([
      [
        'item_created',
        'before_item_moved',
        'item_moved',
        'session_finished',
        'session_stuck',
        'question_asked',
        'comment_added',
        'start_requested',
      ],
      [
        'column_is',
        'moved_by',
        'agent_is',
        'item_is',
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
      ['Refuse', Ban],
      ['Clear session', Eraser],
    ]);
  });
});

describe('descriptionOf', () => {
  it('says what Clear session does in the design’s words, and any other type in the catalog’s', () => {
    expect(descriptionOf(TYPES, 'clear_session')).toBe(
      "Ends an agent's conversation, so the next Send to it starts a new one. What it said stays in the item's activity.",
    );
    expect(descriptionOf(TYPES, 'refuse')).toBe(
      'Stops the move about to happen, saying why. Only after Before item moved.',
    );
    expect(descriptionOf(TYPES, 'gone')).toBe('');
  });
});
