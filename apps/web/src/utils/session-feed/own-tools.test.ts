import {describe, expect, it} from 'vite-plus/test';
import {ownWords, ownWordsFor} from './own-tools';

describe('ownWords', () => {
  it('says what a tool of tukod’s did, with what it did it to', () => {
    expect(ownWords('get_board', {})).toBe('Read the board');
    expect(ownWords('add_tag', {name: 'auth'})).toBe('Added tag auth');
    expect(
      ownWords('set_fact', {key: 'command.serve', value: 'pnpm dev'}),
    ).toBe('Set fact command.serve');
    expect(ownWords('get_task', {task: 'TUK-12'})).toBe('Read TUK-12');
    expect(ownWords('move_task', {task: 'TUK-12', to: 'Review'})).toBe(
      'Moved TUK-12 to Review',
    );
    expect(ownWords('finish_work_item', {number: 2, outcome: 'Done.'})).toBe(
      'Finished W2',
    );
    expect(ownWords('set_test_result', {number: 3, status: 'failed'})).toBe(
      'Marked T3 failed',
    );
    expect(ownWords('update_test_case', {number: 2, item: 1})).toBe(
      'Changed T2 of W1',
    );
    expect(ownWords('rename_tag', {name: 'auth', newName: 'login'})).toBe(
      'Renamed tag auth to login',
    );
  });

  it('still reads as words before its input has come, or without it', () => {
    expect(ownWords('add_tag', {})).toBe('Added a tag');
    expect(ownWords('get_task', {})).toBe('Read the task');
    expect(ownWords('finish_work_item', {outcome: 'Done.'})).toBe(
      'Finished its work item',
    );
    expect(ownWords('move_task', {to: 'Review'})).toBe(
      'Moved the task to Review',
    );
  });

  it('says a tool it doesn’t know by its name', () => {
    expect(ownWords('archive_task', {})).toBe('Used archive task');
  });
});

describe('ownWordsFor', () => {
  it('counts the things several calls in a row did', () => {
    expect(
      ownWordsFor('add_tag', ['Added tag auth', 'Added tag db', 'Added a tag']),
    ).toBe('Added 3 tags');
    expect(ownWordsFor('add_wire', ['Added a wire', 'Added a wire'])).toBe(
      'Added 2 wires',
    );
    expect(ownWordsFor('get_task', ['Read TUK-1', 'Read TUK-2'])).toBe(
      'Read 2 tasks',
    );
  });

  it('counts the times when it was the same thing each time', () => {
    expect(ownWordsFor('get_board', ['Read the board', 'Read the board'])).toBe(
      'Read the board 2 times',
    );
    expect(ownWordsFor('get_task', ['Read TUK-1', 'Read TUK-1'])).toBe(
      'Read TUK-1 2 times',
    );
  });
});
