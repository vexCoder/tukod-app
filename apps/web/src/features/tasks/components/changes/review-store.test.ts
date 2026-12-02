import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {useReview} from './review-store';

const initial = useReview.getState();

beforeEach(() => {
  useReview.setState(initial, true);
});

const note = (number: number, line: number, text: string) => ({
  number,
  path: 'src/google-client.ts',
  side: 'new' as const,
  line,
  code: `line ${line}`,
  text,
});

describe('useReview', () => {
  it('keeps each task’s notes apart, each with its own id', () => {
    const {addNote} = useReview.getState();
    addNote('task-1', note(1, 86, 'Take it from the config.'));
    addNote('task-1', note(3, 12, 'Rename it.'));
    addNote('task-2', note(1, 4, 'Elsewhere.'));

    const {notes} = useReview.getState();
    expect(notes['task-1']!.map(n => [n.number, n.line, n.text])).toEqual([
      [1, 86, 'Take it from the config.'],
      [3, 12, 'Rename it.'],
    ]);
    expect(notes['task-2']!.map(n => n.text)).toEqual(['Elsewhere.']);
    const ids = [...notes['task-1']!, ...notes['task-2']!].map(n => n.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('edits one note, and takes away the ones named', () => {
    const {addNote} = useReview.getState();
    addNote('task-1', note(1, 1, 'one'));
    addNote('task-1', note(1, 2, 'two'));
    addNote('task-1', note(1, 3, 'three'));
    const [one, two, three] = useReview.getState().notes['task-1']!;

    useReview.getState().editNote('task-1', two!.id, 'two, again');
    useReview.getState().removeNotes('task-1', [one!.id, three!.id]);

    expect(useReview.getState().notes['task-1']).toEqual([
      {...two, text: 'two, again'},
    ]);
  });

  it('remembers what was done to a file for its version, by task', () => {
    const {remember} = useReview.getState();
    remember('task-1', 'W1:src/a.ts', 'v1', {collapsed: true});
    remember('task-1', 'W1:src/a.ts', 'v1', {unfolded: true});
    remember('task-1', 'whole:src/a.ts', 'v9', {collapsed: true});
    remember('task-2', 'W1:src/a.ts', 'v1', {unfolded: true});

    expect(useReview.getState().folds).toEqual({
      'task-1': {
        'W1:src/a.ts': {fingerprint: 'v1', collapsed: true, unfolded: true},
        'whole:src/a.ts': {fingerprint: 'v9', collapsed: true},
      },
      'task-2': {'W1:src/a.ts': {fingerprint: 'v1', unfolded: true}},
    });
    remember('task-1', 'W1:src/a.ts', 'v2', {collapsed: false});
    expect(useReview.getState().folds['task-1']!['W1:src/a.ts']).toEqual({
      fingerprint: 'v2',
      collapsed: false,
    });
  });
});
