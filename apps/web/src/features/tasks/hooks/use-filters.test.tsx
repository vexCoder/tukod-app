import {describe, expect, it} from 'vite-plus/test';
import {renderHook} from 'vitest-browser-react';
import {NO_FILTERS} from '@/stores/task-filters';
import {useFilters} from './use-filters';

const COLUMNS = [{id: 'todo'}, {id: 'doing'}];

describe('useFilters', () => {
  it('keeps what is picked for the project’s other page, and for no other project', async () => {
    const board = await renderHook(() => useFilters('p1', COLUMNS));
    expect(board.result.current[0]).toEqual(NO_FILTERS);
    const picked = {columns: ['doing'], types: ['fix'], statuses: []};

    await board.act(() => board.result.current[1](picked));
    await board.unmount();

    const list = await renderHook(() => useFilters('p1', COLUMNS));
    const other = await renderHook(() => useFilters('p2', COLUMNS));
    expect(list.result.current[0]).toEqual(picked);
    expect(other.result.current[0]).toEqual(NO_FILTERS);
  });

  it('drops a picked column that is no longer there', async () => {
    const {result, act} = await renderHook(() => useFilters('p1', COLUMNS));

    await act(() =>
      result.current[1]({...NO_FILTERS, columns: ['gone', 'todo']}),
    );

    expect(result.current[0].columns).toEqual(['todo']);
  });
});
