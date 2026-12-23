import {describe, expect, it} from 'vite-plus/test';
import {tasksPageOf, usePlaces} from './places';

describe('tasksPageOf', () => {
  it('is the page of its tasks each project was last on, or its board', () => {
    const {setTasksPage} = usePlaces.getState();
    setTasksPage('p1', 'board');
    setTasksPage('p1', 'list');
    setTasksPage('p2', 'board');
    const page = (id: string) => tasksPageOf(usePlaces.getState(), id);

    expect([page('p1'), page('p2'), page('p3')]).toEqual([
      'list',
      'board',
      'board',
    ]);
  });

  it('is its board again once the project was gone', () => {
    usePlaces.getState().setTasksPage('p1', 'list');
    usePlaces.getState().forgetProject('p1');

    expect(tasksPageOf(usePlaces.getState(), 'p1')).toBe('board');
  });
});
