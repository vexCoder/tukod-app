import type {
  NewQuestion,
  QuestionRecord,
  QuestionRepository,
  SessionEventRecord,
  SessionRecord,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import {SessionNotFoundError} from '../sessions/session.errors';
import type {SessionStatus, TurnCause} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import {
  BlankAnswerError,
  BlankOptionLabelError,
  BlankQuestionError,
  InvalidOptionError,
  OneOptionOnlyError,
  QuestionNotFoundError,
} from './question.errors';
import {answerText, QuestionService} from './question.service';
import {TaskNotFoundError} from './task.errors';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-1',
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'todo',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  ...stamped,
};

/** A work item of t1, being done now unless told. */
const workItem = (
  number: number,
  status: WorkItemRecord['status'] = 'active',
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  status,
  request: null,
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  ...stamped,
});

const sessionRecord = (
  id: string,
  taskId: string | null,
  agentId: string | null,
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId,
  story: false,
  agentId,
  agent: 'fake',
  agentSessionId: null,
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  ...stamped,
});

/** The sessions that ask: Build's and Review's for the task, and a chat. */
const sessions = [
  sessionRecord('build', 't1', 'a-build'),
  sessionRecord('review', 't1', 'a-review'),
  sessionRecord('chat', null, null),
];

/**
 * Mocks that answer the way the real ones do: `t1` is the only task, with
 * `items` (W3 being done now, and W4 done), `sessions` are the ones there
 * are, and they log and send what they are given. Each session's turn was set
 * off by its cause in `causes`, and it is working unless `statuses` says
 * otherwise. The graph runner runs no chains.
 */
function setup() {
  const items = [workItem(3), workItem(4, 'done')];
  const causes = new Map<string, TurnCause>();
  const statuses = new Map<string, SessionStatus>();
  const events: SessionEventRecord[] = [];
  let questions: QuestionRecord[] = [];
  const log: Array<[string, string, unknown, string | null | undefined]> = [];
  const sent: Array<[string, string, unknown]> = [];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const questionRepository = {
    createQuestion: vi
      .fn<QuestionRepository['createQuestion']>()
      .mockImplementation((input: NewQuestion) => {
        const created: QuestionRecord = {
          id: `q${questions.length + 1}`,
          ...input,
          number:
            Math.max(
              0,
              ...questions
                .filter(q => q.taskId === input.taskId)
                .map(q => q.number),
            ) + 1,
          chosenOptions: [],
          customAnswer: null,
          answeredAt: null,
          workItemId: input.workItemId ?? null,
          sessionId: input.sessionId ?? null,
          ...stamped,
        };
        questions.push(created);
        return Promise.resolve(created);
      }),
    getQuestionByNumber: vi
      .fn<QuestionRepository['getQuestionByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          questions.find(q => q.taskId === taskId && q.number === number) ??
            null,
        ),
      ),
    listQuestionsByTask: vi
      .fn<QuestionRepository['listQuestionsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(questions.filter(q => q.taskId === taskId)),
      ),
    listQuestionsByWorkItem: vi
      .fn<QuestionRepository['listQuestionsByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(questions.filter(q => q.workItemId === workItemId)),
      ),
    updateQuestion: vi
      .fn<QuestionRepository['updateQuestion']>()
      .mockImplementation((id, changes) => {
        questions = questions.map(q =>
          q.id === id ? {...q, ...changes, updatedAt: new Date()} : q,
        );
        return Promise.resolve(questions.some(q => q.id === id));
      }),
    deleteQuestion: vi
      .fn<QuestionRepository['deleteQuestion']>()
      .mockImplementation(id => {
        const before = questions.length;
        questions = questions.filter(q => q.id !== id);
        return Promise.resolve(questions.length < before);
      }),
  };
  const workItemRepository = {
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(items.find(item => item.id === id) ?? null),
      ),
  };
  const sessionService = {
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) => {
        log.push([sessionId, type, data, workItemId]);
        const event = {
          id: `e${log.length}`,
          sessionId,
          seq: log.length,
          createdAt: new Date(),
          type,
          data,
          workItemId: workItemId ?? null,
        };
        events.push(event);
        return Promise.resolve(event);
      }),
    listEvents: vi
      .fn<SessionService['listEvents']>()
      .mockImplementation(id =>
        Promise.resolve(events.filter(e => e.sessionId === id)),
      ),
    currentCause: vi
      .fn<SessionService['currentCause']>()
      .mockImplementation(id => causes.get(id) ?? null),
    send: vi
      .fn<SessionService['send']>()
      .mockImplementation((sessionId, text, options) => {
        sent.push([sessionId, text, options]);
        return Promise.resolve('end_turn');
      }),
    // Like the real one: the session and what it is doing, or refused.
    getSession: vi.fn<SessionService['getSession']>().mockImplementation(id => {
      const found = sessions.find(s => s.id === id);
      return found
        ? Promise.resolve({
            ...found,
            status: statuses.get(id) ?? 'working',
            queued: [],
          })
        : Promise.reject(new SessionNotFoundError(id));
    }),
  };
  const graphRunner = {
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
    personActed: vi.fn<GraphRunner['personActed']>().mockResolvedValue(),
    questionsSettled: vi
      .fn<GraphRunner['questionsSettled']>()
      .mockResolvedValue(),
    unanswered: vi.fn<GraphRunner['unanswered']>().mockResolvedValue(),
    answered: vi.fn<GraphRunner['answered']>().mockResolvedValue(),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // QuestionService only uses these methods, so only those are mocked.
  const service = new QuestionService({
    taskRepository: taskRepository as unknown as TaskRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    graphRunner: graphRunner as unknown as GraphRunner,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    questionRepository,
    sessionService,
    graphRunner,
    boardEvents,
    items,
    causes,
    statuses,
    log,
    sent,
    questions: () => questions,
  };
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('askQuestion', () => {
  it('numbers each question, with its text and options trimmed', async () => {
    const {service, questionRepository} = setup();

    const first = await service.askQuestion('t1', {
      text: ' Which table? ',
      options: [
        {label: ' Reuse it ', description: ' No migration '},
        {label: 'A new one', description: '  '},
        {label: 'Both'},
      ],
    });
    const second = await service.askQuestion('t1', {text: 'Who answers?'});

    expect(questionRepository.createQuestion).toHaveBeenNthCalledWith(1, {
      taskId: 't1',
      text: 'Which table?',
      options: [
        {label: 'Reuse it', description: 'No migration'},
        {label: 'A new one', description: null},
        {label: 'Both', description: null},
      ],
      multiple: false,
      workItemId: null,
      sessionId: null,
    });
    expect(first.number).toBe(1);
    expect(second).toMatchObject({number: 2, options: [], multiple: false});
  });

  it('saves that several options can be picked, when asked so', async () => {
    const {service, questionRepository} = setup();

    await service.askQuestion('t1', {
      text: 'Which tables?',
      options: [{label: 'facts'}, {label: 'tags'}],
      multiple: true,
    });

    expect(questionRepository.createQuestion).toHaveBeenCalledWith(
      expect.objectContaining({multiple: true}),
    );
  });

  it('refuses a blank question, a blank option, or a missing task, and saves nothing', async () => {
    const {service, questionRepository} = setup();

    await expect(service.askQuestion('t1', {text: ' '})).rejects.toStrictEqual(
      new BlankQuestionError(),
    );
    await expect(
      service.askQuestion('t1', {text: 'x', options: [{label: ' '}]}),
    ).rejects.toStrictEqual(new BlankOptionLabelError());
    await expect(
      service.askQuestion('nope', {text: 'x'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    expect(questionRepository.createQuestion).not.toHaveBeenCalled();
  });
});

describe('questions an agent asks', () => {
  it('links one to the work item its agent was doing, and logs it in its session, tagged with the work item and what set its turn off', async () => {
    const {service, log, causes} = setup();
    causes.set('build', {event: 'task_moved', byPerson: false});

    const asked = await service.askQuestion(
      't1',
      {text: ' Which table? ', options: [{label: 'facts'}]},
      {sessionId: 'build', workItemId: 'w3'},
    );

    expect(asked).toMatchObject({
      number: 1,
      workItemId: 'w3',
      sessionId: 'build',
    });
    expect(log).toEqual([
      [
        'build',
        'question_asked',
        {
          number: 1,
          text: 'Which table?',
          options: [{label: 'facts', description: null}],
          multiple: false,
          event: 'task_moved',
        },
        'w3',
      ],
    ]);
  });

  it('logs no event for one asked in a turn no event set off', async () => {
    const {service, log, causes} = setup();
    causes.set('review', {event: null, byPerson: true});

    await service.askQuestion(
      't1',
      {text: 'one'},
      {sessionId: 'review', workItemId: null},
    );
    await service.askQuestion(
      't1',
      {text: 'two'},
      {sessionId: 'build', workItemId: null},
    );

    expect(log.map(([, , data]) => data)).toMatchObject([
      {number: 1, event: null},
      {number: 2, event: null},
    ]);
  });

  it('runs the On question asked chains for the task, from the named agent that asked', async () => {
    const {service, graphRunner} = setup();

    await service.askQuestion(
      't1',
      {text: ' Which table? '},
      {sessionId: 'build', workItemId: 'w3'},
    );
    await service.askQuestion(
      't1',
      {text: 'Ship both?'},
      {sessionId: 'review', workItemId: null},
    );

    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'question_asked',
        {agentId: 'a-build', values: {question: 'Which table?'}},
      ],
      [
        't1',
        'question_asked',
        {agentId: 'a-review', values: {question: 'Ship both?'}},
      ],
    ]);
  });

  it("runs no chains for the chat's questions or the person's own", async () => {
    const {service, graphRunner} = setup();

    await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'chat', workItemId: null},
    );
    await service.askQuestion('t1', {text: 'Who answers?'});

    expect(graphRunner.fire).not.toHaveBeenCalled();
  });

  it('is asked all the same when the chains it runs fail', async () => {
    const {service, graphRunner} = setup();
    graphRunner.fire.mockRejectedValue(new Error('the board is gone'));

    expect(
      await service.askQuestion(
        't1',
        {text: 'Which table?'},
        {sessionId: 'build', workItemId: 'w3'},
      ),
    ).toMatchObject({number: 1, workItemId: 'w3', sessionId: 'build'});
  });

  it("links one the chat asks to no work item, and one the person adds to nothing, logging none of the person's", async () => {
    const {service, log} = setup();

    const chat = await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'chat', workItemId: null},
    );
    const own = await service.askQuestion('t1', {text: 'Who answers?'});

    expect(chat).toMatchObject({workItemId: null, sessionId: 'chat'});
    expect(own).toMatchObject({workItemId: null, sessionId: null});
    expect(log.map(([id]) => id)).toEqual(['chat']);
  });

  it("logs the answer in the asking session and sends it to its agent, both tagged with the work item, as the person's and part of what it was doing", async () => {
    const {service, log, sent, causes} = setup();
    causes.set('build', {event: 'task_moved', byPerson: false});
    await service.askQuestion(
      't1',
      {text: 'Where do tokens live?', options: [{label: 'The OS keychain'}]},
      {sessionId: 'build', workItemId: 'w3'},
    );
    // A later question, from a turn of its own, isn't taken for this one.
    causes.set('build', {event: 'comment_added', byPerson: true});
    await service.askQuestion(
      't1',
      {text: 'And the rest?'},
      {sessionId: 'build', workItemId: null},
    );

    await service.answerQuestion('t1', 1, {options: [0], text: 'for now'});
    await service.answerQuestion('t1', 2, {text: 'In the database'});

    expect(log.slice(2)).toEqual([
      [
        'build',
        'question_answered',
        {number: 1, answer: 'The OS keychain, for now'},
        'w3',
      ],
      [
        'build',
        'question_answered',
        {number: 2, answer: 'In the database'},
        null,
      ],
    ]);
    expect(sent).toEqual([
      [
        'build',
        'The person answered Q1, "Where do tokens live?": The OS keychain, for now',
        {workItemId: 'w3', cause: {event: 'task_moved', byPerson: true}},
      ],
      [
        'build',
        'The person answered Q2, "And the rest?": In the database',
        {workItemId: null, cause: {event: 'comment_added', byPerson: true}},
      ],
    ]);
  });

  it('lets go of what was held back for the agent before it is told the answer', async () => {
    const {service, graphRunner, sessionService, statuses} = setup();
    statuses.set('build', 'idle');
    await service.askQuestion(
      't1',
      {text: 'Which?'},
      {sessionId: 'build', workItemId: 'w3'},
    );

    await service.answerQuestion('t1', 1, {text: 'This one'});

    expect(graphRunner.answered.mock.calls).toEqual([['t1', 'a-build']]);
    expect(
      graphRunner.answered.mock.invocationCallOrder[0] ?? Number.NaN,
    ).toBeLessThan(sessionService.send.mock.invocationCallOrder[0] ?? 0);
    expect(graphRunner.unanswered).not.toHaveBeenCalled();
  });

  it('sends the answer with no event when no event set the asking turn off', async () => {
    const {service, sent} = setup();
    await service.askQuestion(
      't1',
      {text: 'Ship both?'},
      {sessionId: 'review', workItemId: null},
    );

    await service.answerQuestion('t1', 1, {text: 'Yes'});

    expect(sent.map(([, , options]) => options)).toEqual([
      {workItemId: null, cause: {event: null, byPerson: true}},
    ]);
  });

  it('sends a chat its answer as a message like any other', async () => {
    const {service, sent} = setup();
    await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'chat', workItemId: null},
    );

    await service.answerQuestion('t1', 1, {text: 'facts'});

    expect(sent).toEqual([
      [
        'chat',
        'The person answered Q1, "Which table?": facts',
        {workItemId: null},
      ],
    ]);
  });

  it('keeps the answer in the plan, sending nothing, when its work item was stopped since, to be done again', async () => {
    const {service, items, log, sent, questions} = setup();
    await service.askQuestion(
      't1',
      {text: 'one'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    log.length = 0;

    items[0] = workItem(3, 'todo');
    await service.answerQuestion('t1', 1, {text: 'a'});

    expect(sent).toEqual([]);
    expect(questions().map(q => q.customAnswer)).toEqual(['a']);
    expect(log.map(([id, type]) => [id, type])).toEqual([
      ['build', 'question_answered'],
    ]);
  });

  it('an answer about a finished work item still reaches the asker', async () => {
    const {service, items, causes, sent} = setup();
    causes.set('build', {event: 'task_moved', byPerson: false});
    await service.askQuestion(
      't1',
      {text: 'Which name?'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    items[0] = workItem(3, 'done');

    await service.answerQuestion('t1', 1, {text: 'users'});

    // It is part of what the agent was doing, but no longer of the work item.
    expect(sent).toEqual([
      [
        'build',
        'The person answered Q1, "Which name?": users',
        {workItemId: null, cause: {event: 'task_moved', byPerson: true}},
      ],
    ]);
  });

  it('is answered all the same when its agent can’t be sent the answer', async () => {
    const {service, sessionService, questions} = setup();
    await service.askQuestion(
      't1',
      {text: 'Which?'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    // Not a mock: one would catch the rejection itself, hiding it left unhandled.
    Object.assign(sessionService, {
      send: () => Promise.reject(new Error('the agent is gone')),
    });

    expect(
      await service.answerQuestion('t1', 1, {text: 'This one'}),
    ).toMatchObject({customAnswer: 'This one', answeredAt: now});
    expect(questions()[0]?.customAnswer).toBe('This one');
  });

  it("starts the task's loop counts again before the answer goes to its agent, whoever asked", async () => {
    const {service, graphRunner, sessionService} = setup();
    await service.askQuestion(
      't1',
      {text: 'Which?'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    await service.askQuestion('t1', {text: 'Who answers?'});

    await service.answerQuestion('t1', 1, {text: 'This one'});
    await service.answerQuestion('t1', 2, {text: 'Sam'});

    expect(graphRunner.personActed.mock.calls).toEqual([['t1'], ['t1']]);
    expect(sessionService.send).toHaveBeenCalledOnce();
    expect(
      graphRunner.personActed.mock.invocationCallOrder[0] ?? Number.NaN,
    ).toBeLessThan(sessionService.send.mock.invocationCallOrder[0] ?? 0);
  });

  it("sends nothing for a question the person added, or one that's refused", async () => {
    const {service, log, sent, graphRunner} = setup();
    await service.askQuestion('t1', {text: 'Who answers?'});
    await service.askQuestion(
      't1',
      {text: 'Which?', options: [{label: 'a'}]},
      {sessionId: 'build', workItemId: 'w3'},
    );
    log.length = 0;

    await service.answerQuestion('t1', 1, {text: 'Sam'});
    graphRunner.personActed.mockClear();
    await expect(
      service.answerQuestion('t1', 2, {options: [5]}),
    ).rejects.toStrictEqual(new InvalidOptionError(2, 5));

    expect(log).toEqual([]);
    expect(sent).toEqual([]);
    expect(graphRunner.personActed).not.toHaveBeenCalled();
  });

  it("lists a work item's questions: the ones its agent asked", async () => {
    const {service} = setup();
    const by = (workItemId: string) => ({sessionId: 'build', workItemId});
    await service.askQuestion('t1', {text: 'one'}, by('w3'));
    await service.askQuestion('t1', {text: 'two'}, by('w4'));
    await service.askQuestion('t1', {text: 'three'}, by('w3'));
    await service.askQuestion('t1', {text: 'four'});

    expect(
      (await service.listWorkItemQuestions('w3')).map(q => q.number),
    ).toEqual([1, 3]);
  });
});

describe('answerQuestion', () => {
  const asked = async (multiple = false) => {
    const setUp = setup();
    await setUp.service.askQuestion('t1', {
      text: 'Which tables?',
      options: [{label: 'Reuse it'}, {label: 'A new one'}, {label: 'A view'}],
      multiple,
    });
    return setUp;
  };

  it('takes one option', async () => {
    const {service, questions, questionRepository} = await asked();

    const answered = await service.answerQuestion('t1', 1, {options: [1]});

    const changes = {chosenOptions: [1], customAnswer: null, answeredAt: now};
    expect(questionRepository.updateQuestion).toHaveBeenCalledWith(
      'q1',
      changes,
    );
    expect(answered).toMatchObject({...changes, updatedAt: now});
    expect(questions()[0]).toMatchObject(changes);
  });

  it('takes several options when the question allows it, each once and in order', async () => {
    const {service, questions} = await asked(true);

    await service.answerQuestion('t1', 1, {options: [2, 0, 2]});

    expect(questions()[0]).toMatchObject({chosenOptions: [0, 2]});
  });

  it('takes options and own words together, the words trimmed', async () => {
    const {service, questions} = await asked(true);

    await service.answerQuestion('t1', 1, {
      options: [0, 2],
      text: ' and a cache ',
    });

    expect(questions()[0]).toMatchObject({
      chosenOptions: [0, 2],
      customAnswer: 'and a cache',
    });
  });

  it("takes the person's own words alone, and replaces an earlier answer", async () => {
    const {service, questions} = await asked();
    await service.answerQuestion('t1', 1, {options: [0]});

    await service.answerQuestion('t1', 1, {text: ' Neither: a view '});

    expect(questions()[0]).toMatchObject({
      chosenOptions: [],
      customAnswer: 'Neither: a view',
    });
  });

  it('refuses several options for a question that takes one, even with words', async () => {
    const {service, questionRepository} = await asked();

    await expect(
      service.answerQuestion('t1', 1, {options: [0, 1]}),
    ).rejects.toStrictEqual(new OneOptionOnlyError(1));
    await expect(
      service.answerQuestion('t1', 1, {options: [0, 1], text: 'both'}),
    ).rejects.toStrictEqual(new OneOptionOnlyError(1));
    expect(questionRepository.updateQuestion).not.toHaveBeenCalled();
  });

  it('refuses an answer with neither options nor words', async () => {
    const {service, questionRepository} = await asked();

    for (const answer of [
      {},
      {options: []},
      {text: ' '},
      {options: [], text: ''},
    ]) {
      await expect(
        service.answerQuestion('t1', 1, answer),
      ).rejects.toStrictEqual(new BlankAnswerError());
    }
    expect(questionRepository.updateQuestion).not.toHaveBeenCalled();
  });

  it("refuses an option it doesn't have, or a question that isn't there", async () => {
    const {service, questionRepository} = await asked(true);

    await expect(
      service.answerQuestion('t1', 1, {options: [0, 3], text: 'x'}),
    ).rejects.toStrictEqual(new InvalidOptionError(1, 3));
    await expect(
      service.answerQuestion('t1', 9, {options: [0]}),
    ).rejects.toStrictEqual(new QuestionNotFoundError(9));
    expect(questionRepository.updateQuestion).not.toHaveBeenCalled();
  });
});

describe('what waits on questions', () => {
  it('may go on after each one answered or taken back, whoever asked it and whether an agent is told or not', async () => {
    const {service, graphRunner} = setup();
    const settled = graphRunner.questionsSettled;
    await service.askQuestion('t1', {text: 'Ship it?'});
    for (const [sessionId, workItemId] of [
      ['chat', null],
      ['build', 'w3'],
      // Its work item is done: its agent isn't told.
      ['build', 'w4'],
      ['build', 'w3'],
    ] as const) {
      await service.askQuestion(
        't1',
        {text: 'Which?'},
        {sessionId, workItemId},
      );
    }
    await service.askQuestion('t1', {text: 'Taken back'});
    expect(settled).not.toHaveBeenCalled();

    for (const [at, number] of [1, 2, 3, 4].entries()) {
      await service.answerQuestion('t1', number, {text: 'Yes'});
      expect(settled).toHaveBeenCalledTimes(at + 1);
    }
    await service.removeQuestion('t1', 5);
    await service.removeQuestion('t1', 6);

    expect(settled.mock.calls).toEqual(Array.from({length: 6}, () => ['t1']));
  });

  it('is asked to go on only once the answer is saved and on its way to the agent that asked', async () => {
    const {service, graphRunner, sent, questions} = setup();
    const by = {sessionId: 'build', workItemId: 'w3'};
    await service.askQuestion('t1', {text: 'Which?'}, by);
    await service.askQuestion('t1', {text: 'And this?'}, by);
    const seen: unknown[] = [];
    graphRunner.questionsSettled.mockImplementation(() => {
      seen.push([questions().map(q => q.customAnswer), sent.length]);
      return Promise.resolve();
    });

    await service.answerQuestion('t1', 1, {text: 'This'});
    await service.removeQuestion('t1', 2);

    expect(seen).toEqual([
      [['This', null], 1],
      [['This'], 2],
    ]);
  });

  it('is left waiting by an answer or a removal that is refused', async () => {
    const {service, graphRunner} = setup();
    await service.askQuestion('t1', {text: 'Which?'});

    await expect(service.answerQuestion('t1', 1, {})).rejects.toStrictEqual(
      new BlankAnswerError(),
    );
    await expect(service.removeQuestion('t1', 9)).rejects.toStrictEqual(
      new QuestionNotFoundError(9),
    );

    expect(graphRunner.questionsSettled).not.toHaveBeenCalled();
  });
});

describe('answerText', () => {
  const question = {
    id: 'q1',
    taskId: 't1',
    number: 1,
    text: 'Which tables?',
    options: [
      {label: 'facts', description: null},
      {label: 'tags', description: null},
      {label: 'tasks', description: null},
    ],
    multiple: true,
    chosenOptions: [] as number[],
    customAnswer: null as string | null,
    answeredAt: null as Date | null,
    workItemId: null,
    sessionId: null,
    createdAt: now,
    updatedAt: now,
  };

  it('is null until the question is answered', () => {
    expect(answerText(question)).toBeNull();
  });

  it("gives the options' labels, then the person's own words", () => {
    const answered = {...question, answeredAt: now};

    expect(answerText({...answered, chosenOptions: [0, 2]})).toBe(
      'facts, tasks',
    );
    expect(
      answerText({
        ...answered,
        chosenOptions: [1],
        customAnswer: 'and a cache',
      }),
    ).toBe('tags, and a cache');
    expect(answerText({...answered, customAnswer: 'none of them'})).toBe(
      'none of them',
    );
  });
});

describe('removeQuestion and listQuestions', () => {
  it('removes a question by number, and lists the rest', async () => {
    const {service, questionRepository} = setup();
    await service.askQuestion('t1', {text: 'one'});
    await service.askQuestion('t1', {text: 'two'});

    await service.removeQuestion('t1', 1);

    expect(questionRepository.deleteQuestion).toHaveBeenCalledWith('q1');
    expect((await service.listQuestions('t1')).map(q => q.text)).toEqual([
      'two',
    ]);
    await expect(service.removeQuestion('t1', 1)).rejects.toStrictEqual(
      new QuestionNotFoundError(1),
    );
  });

  it('pauses an agent that waits for its answer, to be told there is none once it goes on', async () => {
    const {service, graphRunner, sent, causes, statuses} = setup();
    causes.set('build', {event: 'task_moved', byPerson: false});
    await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    statuses.set('build', 'idle');

    await service.removeQuestion('t1', 1);

    expect(sent).toEqual([]);
    expect(graphRunner.unanswered.mock.calls).toEqual([
      [
        't1',
        'a-build',
        {
          text: 'The person took back Q1, "Which table?", without an answer. Go on as you think best.',
          event: 'task_moved',
        },
      ],
    ]);
    expect(graphRunner.answered).not.toHaveBeenCalled();
  });

  it('tells one still at work at once, pausing nothing', async () => {
    const {service, sent, causes} = setup();
    causes.set('build', {event: 'task_moved', byPerson: false});
    await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'build', workItemId: 'w3'},
    );

    await service.removeQuestion('t1', 1);

    expect(sent).toEqual([
      [
        'build',
        'The person took back Q1, "Which table?", without an answer. Go on as you think best.',
        {workItemId: 'w3', cause: {event: 'task_moved', byPerson: true}},
      ],
    ]);
  });

  it('doesn’t tell the agent that removes its own', async () => {
    const {service, sent} = setup();
    await service.askQuestion(
      't1',
      {text: 'Which table?'},
      {sessionId: 'chat', workItemId: null},
    );

    await service.removeQuestion('t1', 1, 'chat');

    expect(sent).toEqual([]);
    expect(await service.listQuestions('t1')).toEqual([]);
  });

  it("tells no agent of one that was answered, was the person's own, or was asked on a work item that was stopped since", async () => {
    const {service, items, sent} = setup();
    await service.askQuestion(
      't1',
      {text: 'one'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    await service.answerQuestion('t1', 1, {text: 'yes'});
    await service.askQuestion('t1', {text: 'two'});
    await service.askQuestion(
      't1',
      {text: 'three'},
      {sessionId: 'build', workItemId: 'w3'},
    );
    items[0] = workItem(3, 'todo');
    sent.length = 0;

    for (const number of [1, 2, 3]) await service.removeQuestion('t1', number);

    expect(sent).toEqual([]);
  });
});

describe('whoever watches the board', () => {
  it('hears of each question asked, answered or removed, and of nothing refused', async () => {
    const {service, boardEvents} = setup();
    const told = () => boardEvents.changed.mock.calls;

    await service.askQuestion('t1', {text: 'one'});
    expect(told()).toEqual([['t1']]);
    await service.answerQuestion('t1', 1, {text: 'yes'});
    expect(told()).toEqual([['t1'], ['t1']]);
    await service.removeQuestion('t1', 1);
    expect(told()).toEqual([['t1'], ['t1'], ['t1']]);

    await expect(service.askQuestion('t1', {text: ' '})).rejects.toStrictEqual(
      new BlankQuestionError(),
    );
    await expect(
      service.answerQuestion('t1', 1, {text: 'x'}),
    ).rejects.toStrictEqual(new QuestionNotFoundError(1));
    await expect(service.removeQuestion('t1', 1)).rejects.toStrictEqual(
      new QuestionNotFoundError(1),
    );
    expect(told()).toHaveLength(3);
  });
});
