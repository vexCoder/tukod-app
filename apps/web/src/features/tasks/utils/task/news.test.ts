import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {above, thingsIn} from './news';
import type {Step} from './steps';

const at = new Date('2026-11-30T14:04:00');

const event = (id: string, type: string): SessionEvent => ({
  id,
  sessionId: 's1',
  seq: 1,
  type,
  data: {},
  createdAt: at,
  workItemId: null,
});

const comment = (id: string): Step => ({
  id,
  entries: [
    {kind: 'said', id, author: 'You', mine: true, text: id, at},
    {
      kind: 'agent',
      id: `run-${id}`,
      author: 'Build',
      sessionId: 's1',
      events: [
        event(`${id}-call`, 'tool_call'),
        event(`${id}-answer`, 'message'),
      ],
      draft: null,
    },
  ],
});

const steps = [comment('c3'), comment('c2'), comment('c1')];

describe('thingsIn', () => {
  it('counts what was said and what happened, not what an agent did between', () => {
    expect(thingsIn([comment('c1')])).toEqual(['c1', 'c1-answer']);
  });
});

describe('above', () => {
  it('is the steps on top of the one being read', () => {
    expect(above(steps, 'c1').map(s => s.id)).toEqual(['c3', 'c2']);
    expect(above(steps, 'c3')).toEqual([]);
  });

  it('is none at the top, or when that step is gone', () => {
    expect(above(steps, null)).toEqual([]);
    expect(above(steps, 'c9')).toEqual([]);
  });
});
