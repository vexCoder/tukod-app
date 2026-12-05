import {describe, expect, it, vi} from 'vite-plus/test';
import {WorkflowEvents} from './workflow-events';

describe('WorkflowEvents', () => {
  it('tells each watcher which workflow changed, until it stops watching', () => {
    const events = new WorkflowEvents();
    const one = vi.fn<(id: string) => void>();
    const two = vi.fn<(id: string) => void>();
    const stopOne = events.watch(one);
    events.watch(two);

    events.changed('wf1');
    stopOne();
    events.changed('wf2');

    expect(one.mock.calls).toEqual([['wf1']]);
    expect(two.mock.calls).toEqual([['wf1'], ['wf2']]);
  });

  it('tells those watching when it changed, even if one stops while told', () => {
    const events = new WorkflowEvents();
    const later = vi.fn<(id: string) => void>();
    let stopLater = () => {};
    events.watch(() => stopLater());
    stopLater = events.watch(later);

    events.changed('wf1');
    events.changed('wf2');

    expect(later.mock.calls).toEqual([['wf1']]);
  });
});
