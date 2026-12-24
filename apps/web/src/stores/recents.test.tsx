import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {useRecents} from './recents';

const {opened} = useRecents.getState();
const ids = () => useRecents.getState().recents.map(r => r.id);

beforeEach(() => useRecents.setState({recents: []}));

describe('useRecents', () => {
  it('has each once, the last open first', () => {
    opened({kind: 'task', id: 't1'});
    opened({kind: 'workflow', id: 'w1'});
    opened({kind: 'chat', id: 'c1', projectId: null});
    opened({kind: 'task', id: 't1'});

    expect(ids()).toEqual(['t1', 'c1', 'w1']);
  });

  it('forgets the oldest past twelve', () => {
    for (let n = 1; n <= 13; n += 1) opened({kind: 'task', id: `t${n}`});

    expect(ids()).toHaveLength(12);
    expect(ids()[0]).toBe('t13');
    expect(ids().at(-1)).toBe('t2');
  });
});
