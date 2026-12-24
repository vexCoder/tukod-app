import type {
  CodeCommentRecord,
  CodeCommentRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import {
  BlankCodeCommentError,
  CodeCommentNotFoundError,
} from './code-comment.errors';
import {CodeCommentService} from './code-comment.service';
import {TaskNotFoundError} from './task.errors';
import {WorkItemNotFoundError} from './work-item.errors';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const place = {
  from: {side: 'new' as const, line: 5},
  to: {side: 'new' as const, line: 5},
  numbers: {from: 5, to: 5},
  lines: ['+const a = 1;'],
};
const said = {path: 'src/a.ts', place, text: 'Rename it.', item: null};

/** Mocks that answer the way the real repositories do: `t1` is the only task, with W1 and W2. */
function setup() {
  let comments: CodeCommentRecord[] = [];
  const items = [1, 2].map(
    number => ({id: `w${number}`, taskId: 't1', number}) as WorkItemRecord,
  );
  const taskRepository = {
    getTask: (id: string) =>
      Promise.resolve(id === 't1' ? ({id} as TaskRecord) : null),
  };
  const workItemRepository = {
    listWorkItemsByTask: (taskId: string) =>
      Promise.resolve(items.filter(i => i.taskId === taskId)),
    getWorkItemByNumber: (taskId: string, number: number) =>
      Promise.resolve(
        items.find(i => i.taskId === taskId && i.number === number) ?? null,
      ),
  };
  const codeCommentRepository = {
    createComment: vi
      .fn<CodeCommentRepository['createComment']>()
      .mockImplementation(input => {
        const created = {
          id: `c${comments.length + 1}`,
          ...input,
          number: comments.length + 1,
          askedAt: null,
          doneAt: null,
          outcome: null,
          ...stamped,
        };
        comments.push(created);
        return Promise.resolve(created);
      }),
    getCommentByNumber: vi
      .fn<CodeCommentRepository['getCommentByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          comments.find(c => c.taskId === taskId && c.number === number) ??
            null,
        ),
      ),
    listCommentsByTask: vi
      .fn<CodeCommentRepository['listCommentsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(comments.filter(c => c.taskId === taskId)),
      ),
    updateComment: vi
      .fn<CodeCommentRepository['updateComment']>()
      .mockImplementation((id, changes) => {
        comments = comments.map(c => (c.id === id ? {...c, ...changes} : c));
        return Promise.resolve(true);
      }),
    deleteComment: vi
      .fn<CodeCommentRepository['deleteComment']>()
      .mockImplementation(id => {
        comments = comments.filter(c => c.id !== id);
        return Promise.resolve(true);
      }),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // CodeCommentService only uses these methods, so only those are mocked.
  const service = new CodeCommentService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    codeCommentRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {service, codeCommentRepository, boardEvents};
}

describe('CodeCommentService', () => {
  it('adds comments numbered, trimmed, each with the number of the work item whose lines it is about', async () => {
    const {service, codeCommentRepository, boardEvents} = setup();

    const first = await service.addComment('t1', {
      ...said,
      item: 2,
      text: '  Rename it.\n',
    });
    await service.addComment('t1', {...said, text: 'Why?'});

    expect(first).toEqual({
      id: 'c1',
      taskId: 't1',
      number: 1,
      item: 2,
      path: 'src/a.ts',
      place,
      text: 'Rename it.',
      askedAt: null,
      doneAt: null,
      outcome: null,
      ...stamped,
    });
    expect(codeCommentRepository.createComment.mock.calls[0]).toEqual([
      {
        taskId: 't1',
        workItemId: 'w2',
        path: 'src/a.ts',
        place,
        text: 'Rename it.',
      },
    ]);
    expect(
      (await service.listComments('t1')).map(c => [c.number, c.item, c.text]),
    ).toEqual([
      [1, 2, 'Rename it.'],
      [2, null, 'Why?'],
    ]);
    expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1']]);
  });

  it('refuses a blank one, and one on a task or work item that is gone', async () => {
    const {service, codeCommentRepository} = setup();

    await expect(
      service.addComment('t1', {...said, text: ' \n'}),
    ).rejects.toStrictEqual(new BlankCodeCommentError());
    await expect(service.addComment('t9', said)).rejects.toStrictEqual(
      new TaskNotFoundError('t9'),
    );
    await expect(
      service.addComment('t1', {...said, item: 9}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    expect(codeCommentRepository.createComment).not.toHaveBeenCalled();
  });

  it('is done once an agent says what it did, and open again once the person edits it', async () => {
    vi.useFakeTimers({now: new Date(1000), toFake: ['Date']});
    const {service} = setup();
    await service.addComment('t1', said);

    await service.markAsked('t1', [1]);
    await service.finishComment('t1', 1, ' Renamed it. ');
    expect(await service.listComments('t1')).toMatchObject([
      {
        askedAt: new Date(1000),
        doneAt: new Date(1000),
        outcome: 'Renamed it.',
      },
    ]);

    await service.editComment('t1', 1, ' Rename it to b. ');
    expect(await service.listComments('t1')).toMatchObject([
      {
        text: 'Rename it to b.',
        askedAt: null,
        doneAt: null,
        outcome: null,
      },
    ]);
    vi.useRealTimers();
  });

  it('marks only the ones sent as asked for, but one deleted meanwhile', async () => {
    const {service} = setup();
    await service.addComment('t1', said);
    await service.addComment('t1', said);
    await service.addComment('t1', said);

    await service.markAsked('t1', [1, 3, 9]);

    expect(
      (await service.listComments('t1')).map(c => c.askedAt !== null),
    ).toEqual([true, false, true]);
  });

  it('removes one, telling the board', async () => {
    const {service, boardEvents} = setup();
    await service.addComment('t1', said);
    boardEvents.changed.mockClear();

    await service.removeComment('t1', 1);

    expect(await service.listComments('t1')).toEqual([]);
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
  });

  it('refuses a number the task has no comment with, and a blank change', async () => {
    const {service, codeCommentRepository} = setup();
    await service.addComment('t1', said);
    const gone = new CodeCommentNotFoundError(4);

    await expect(service.editComment('t1', 4, 'x')).rejects.toStrictEqual(gone);
    await expect(service.removeComment('t1', 4)).rejects.toStrictEqual(gone);
    await expect(service.finishComment('t1', 4, 'x')).rejects.toStrictEqual(
      gone,
    );
    await expect(service.editComment('t1', 1, ' ')).rejects.toStrictEqual(
      new BlankCodeCommentError(),
    );
    await expect(service.finishComment('t1', 1, ' ')).rejects.toStrictEqual(
      new BlankCodeCommentError(),
    );
    expect(codeCommentRepository.updateComment).not.toHaveBeenCalled();
  });
});
