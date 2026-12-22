import type {
  ProjectRecord,
  ProjectRepository,
  SessionRecord,
  SessionRepository,
  TaskRecord,
  TaskRepository,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {SessionStatus} from './live-session';
import {
  type RunningSession,
  RunningSessionService,
} from './running-session.service';
import type {StatusListener} from './session.service';

const tukod = {id: 'p1', key: 'TUK', name: 'tukod'} as ProjectRecord;
const linkhq = {id: 'p2', key: 'LHQ', name: 'linkhq'} as ProjectRecord;
const task = {id: 't1', projectId: 'p1', number: 12} as TaskRecord;
const agents = [
  {id: 'a-build', name: 'Build'},
  {id: 'a-review', name: 'Reviewer'},
] as WorkflowAgentRecord[];
const items = [
  {id: 'w2', taskId: 't1', number: 2},
  {id: 'w3', taskId: 't1', number: 3},
] as WorkItemRecord[];

const session = (
  id: string,
  projectId: string | null,
  more: Partial<SessionRecord> = {},
) =>
  ({
    id,
    projectId,
    taskId: null,
    agentId: null,
    ...more,
  }) as SessionRecord;

/**
 * Mocks that answer the way the real ones do: the repositories find what is
 * saved, and the session service tells its status listeners each change.
 * `chat` is linkhq's chat; `build` is TUK-12's Build agent, its turn now on
 * the work item `on` names, W2 until told otherwise; `review` is its Reviewer,
 * on none; `home` is a chat with no project.
 */
function setup() {
  const sessions = [
    session('chat', 'p2'),
    session('build', 'p1', {taskId: 't1', agentId: 'a-build'}),
    session('review', 'p1', {taskId: 't1', agentId: 'a-review'}),
    session('home', null),
  ];
  const on = new Map([['build', 'w2']]);
  const listeners = new Set<StatusListener>();
  // While held, reading a session waits until it is let go.
  let held: Promise<void> | null = null;
  const sessionService = {
    onStatus: vi.fn<(listener: StatusListener) => () => void>(listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    currentItem: vi.fn<(id: string) => string | null>(id => on.get(id) ?? null),
  };
  const find =
    <T extends {id: string}>(rows: T[]) =>
    (id: string) =>
      Promise.resolve(rows.find(r => r.id === id) ?? null);
  const service = new RunningSessionService({
    sessionService,
    sessionRepository: {
      getSession: vi.fn<SessionRepository['getSession']>(async id => {
        await held;
        return find(sessions)(id);
      }),
    } as unknown as SessionRepository,
    projectRepository: {
      getProject: vi.fn<ProjectRepository['getProject']>(find([tukod, linkhq])),
    } as unknown as ProjectRepository,
    taskRepository: {
      getTask: vi.fn<TaskRepository['getTask']>(find([task])),
    } as unknown as TaskRepository,
    workItemRepository: {
      getWorkItem: vi.fn<WorkItemRepository['getWorkItem']>(find(items)),
    } as unknown as WorkItemRepository,
    workflowAgentRepository: {
      getAgent: vi.fn<WorkflowAgentRepository['getAgent']>(find(agents)),
    } as unknown as WorkflowAgentRepository,
  });
  const status = (id: string, now: SessionStatus) => {
    for (const listener of listeners) listener(id, {status: now, queued: []});
  };
  const remove = (id: string) => {
    sessions.splice(
      sessions.findIndex(s => s.id === id),
      1,
    );
  };
  const hold = () => {
    let letGo = () => {};
    held = new Promise(resolve => {
      letGo = resolve;
    });
    return letGo;
  };
  return {service, status, remove, listeners, hold, on};
}

const chat = {
  sessionId: 'chat',
  status: 'working',
  project: {id: 'p2', key: 'LHQ', name: 'linkhq'},
  task: null,
  agent: null,
  workItem: null,
};
const building = {
  sessionId: 'build',
  status: 'working',
  project: {id: 'p1', key: 'TUK', name: 'tukod'},
  task: {id: 't1', key: 'TUK-12'},
  agent: 'Build',
  workItem: 2,
};

describe('listRunning', () => {
  it('lists every project’s sessions that work or wait on their person, newest first, each with what it is', async () => {
    const {service, status} = setup();
    service.listen();

    status('chat', 'working');
    status('build', 'working');
    status('review', 'waiting');

    expect(await service.listRunning()).toEqual([
      {
        ...building,
        sessionId: 'review',
        status: 'waiting',
        agent: 'Reviewer',
        workItem: null,
      },
      building,
      chat,
    ]);
  });

  it('names the work item an agent does now, as it goes from one to the next', async () => {
    const {service, status, on} = setup();
    service.listen();
    status('build', 'working');

    on.set('build', 'w3');
    expect(await service.listRunning()).toEqual([{...building, workItem: 3}]);
    // Answering a comment is about none.
    on.delete('build');
    expect(await service.listRunning()).toEqual([
      {...building, workItem: null},
    ]);
  });

  it('lists a chat with no project, with none named', async () => {
    const {service, status} = setup();
    service.listen();

    status('home', 'working');

    expect(await service.listRunning()).toEqual([
      {...chat, sessionId: 'home', project: null},
    ]);
  });

  it('keeps a session’s place when it starts waiting, and drops it once it is idle', async () => {
    const {service, status} = setup();
    service.listen();
    status('chat', 'working');
    status('build', 'working');

    status('chat', 'waiting');
    status('build', 'idle');

    expect(await service.listRunning()).toEqual([{...chat, status: 'waiting'}]);
  });

  it('puts a session that runs again at the top', async () => {
    const {service, status} = setup();
    service.listen();
    status('chat', 'working');
    status('build', 'working');
    status('chat', 'idle');

    status('chat', 'working');

    expect((await service.listRunning()).map(s => s.sessionId)).toEqual([
      'chat',
      'build',
    ]);
  });

  it('leaves out a session deleted while it ran, and hears nothing once stopped', async () => {
    const {service, status, remove, listeners} = setup();
    const stop = service.listen();
    status('chat', 'working');
    status('build', 'working');
    remove('chat');

    stop();
    status('review', 'working');

    expect(await service.listRunning()).toEqual([building]);
    expect(listeners.size).toBe(0);
  });
});

describe('watchRunning', () => {
  it('tells the running sessions now, then after each change, until it is stopped', async () => {
    const {service, status} = setup();
    service.listen();
    status('chat', 'working');
    const heard: string[][] = [];

    const stop = service.watchRunning(list =>
      heard.push(list.map(s => `${s.sessionId} ${s.status}`)),
    );
    await vi.waitFor(() => expect(heard).toEqual([['chat working']]));
    status('build', 'working');
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    stop();
    status('chat', 'idle');
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(heard).toEqual([
      ['chat working'],
      ['build working', 'chat working'],
    ]);
  });

  it('tells nothing once stopped, even what it was reading as it stopped', async () => {
    const {service, status, hold} = setup();
    service.listen();
    status('chat', 'working');
    const letGo = hold();
    const heard = vi.fn<(sessions: RunningSession[]) => void>();

    const stop = service.watchRunning(heard);
    await new Promise(resolve => setTimeout(resolve, 10));
    stop();
    letGo();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(heard).not.toHaveBeenCalled();
  });
});
