import type {
  NewQuestion,
  QuestionRecord,
  QuestionRepository,
  SessionRecord,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {GraphRunner} from '../boards/graph-runner';
import {SessionNotFoundError} from '../sessions/session.errors';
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
  worktreePath: '/wt/TUK-1/combined',
  approvedAt: null,
  fromBranch: 'dev',
  ...stamped,
};

/** A work item of t1. */
const workItem = (number: number): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `W${number}`,
  description: '',
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  worktreePath: `/wt/TUK-1/W${number}`,
  sendCounts: {node: 3},
  heldSend: null,
  ...stamped,
});

const sessionRecord = (
  id: string,
  taskId: string | null,
  workItemId: string | null,
  agentId: string | null,
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId,
  workItemId,
  agentId,
  agent: 'fake',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  ...stamped,
});

/**
 * The sessions that ask: Build's for W3 and W4, Review's for the whole task,
 * and the project's chat.
 */
const sessions = [
  sessionRecord('s3', 't1', 'w3', 'build'),
  sessionRecord('s4', 't1', 'w4', 'build'),
  sessionRecord('whole', 't1', null, 'review'),
  sessionRecord('chat', null, null, null),
];

/**
 * Mocks that answer the way the real ones do: `t1` is the only task, with W3
 * and W4, `sessions` are the ones there are, and they log and send what they
 * are given. The graph runner runs no chains.
 */
function setup() {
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
        Promise.resolve(
          [workItem(3), workItem(4)].find(item => item.id === id) ?? null,
        ),
      ),
  };
  const sessionService = {
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) => {
        log.push([sessionId, type, data, workItemId]);
        return Promise.resolve({
          id: `e${log.length}`,
          sessionId,
          seq: log.length,
          createdAt: new Date(),
          type,
          data,
          workItemId: workItemId ?? null,
        });
      }),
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
        ? Promise.resolve({...found, status: 'working', queued: []})
        : Promise.reject(new SessionNotFoundError(id));
    }),
  };
  const graphRunner = {
    fire: vi.fn<GraphRunner['fire']>().mockResolvedValue(),
    personActed: vi.fn<GraphRunner['personActed']>().mockResolvedValue(),
  };
  // QuestionService only uses these methods, so only those are mocked.
  const service = new QuestionService({
    taskRepository: taskRepository as unknown as TaskRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    graphRunner: graphRunner as unknown as GraphRunner,
  });
  return {
    service,
    questionRepository,
    sessionService,
    graphRunner,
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
  it("links one to the asking agent's work item, and logs it in its session, tagged with the work item", async () => {
    const {service, log} = setup();

    const asked = await service.askQuestion(
      't1',
      {text: ' Which table? ', options: [{label: 'facts'}]},
      {sessionId: 's3', workItemId: 'w3'},
    );

    expect(asked).toMatchObject({
      number: 1,
      workItemId: 'w3',
      sessionId: 's3',
    });
    expect(log).toEqual([
      [
        's3',
        'question_asked',
        {
          number: 1,
          text: 'Which table?',
          options: [{label: 'facts', description: null}],
          multiple: false,
        },
        'w3',
      ],
    ]);
  });

  it('runs the On question asked chains for its work item, from the named agent that asked', async () => {
    const {service, graphRunner, log} = setup();

    await service.askQuestion(
      't1',
      {text: ' Which table? '},
      {sessionId: 's3', workItemId: 'w3'},
    );
    await service.askQuestion(
      't1',
      {text: 'Ship both?'},
      {sessionId: 'whole', workItemId: null},
    );

    expect(graphRunner.fire.mock.calls).toEqual([
      [
        't1',
        'question_asked',
        {
          item: workItem(3),
          agentId: 'build',
          values: {question: 'Which table?'},
        },
      ],
      [
        't1',
        'question_asked',
        {item: null, agentId: 'review', values: {question: 'Ship both?'}},
      ],
    ]);
    expect(log.map(([id, type, , item]) => [id, type, item])).toEqual([
      ['s3', 'question_asked', 'w3'],
      ['whole', 'question_asked', null],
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
        {sessionId: 's3', workItemId: 'w3'},
      ),
    ).toMatchObject({number: 1, workItemId: 'w3', sessionId: 's3'});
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

  it('logs the answer in the asking session and sends it to its agent, both tagged with the work item', async () => {
    const {service, log, sent} = setup();
    await service.askQuestion(
      't1',
      {text: 'Where do tokens live?', options: [{label: 'The OS keychain'}]},
      {sessionId: 's3', workItemId: 'w3'},
    );

    await service.answerQuestion('t1', 1, {options: [0], text: 'for now'});

    expect(log.at(-1)).toEqual([
      's3',
      'question_answered',
      {number: 1, answer: 'The OS keychain, for now'},
      'w3',
    ]);
    expect(sent).toEqual([
      [
        's3',
        'The person answered Q1, "Where do tokens live?": The OS keychain, for now',
        {workItemId: 'w3'},
      ],
    ]);
  });

  it("starts its work item's loop counts again before the answer goes to its agent", async () => {
    const {service, graphRunner, sessionService} = setup();
    await service.askQuestion(
      't1',
      {text: 'Which?'},
      {sessionId: 's4', workItemId: 'w4'},
    );
    await service.askQuestion(
      't1',
      {text: 'Ship both?'},
      {sessionId: 'whole', workItemId: null},
    );
    await service.askQuestion('t1', {text: 'Who answers?'});

    await service.answerQuestion('t1', 1, {text: 'This one'});
    await service.answerQuestion('t1', 2, {text: 'Yes'});
    await service.answerQuestion('t1', 3, {text: 'Sam'});

    expect(graphRunner.personActed.mock.calls).toEqual([['w4']]);
    expect(
      graphRunner.personActed.mock.invocationCallOrder[0] ?? 0,
    ).toBeLessThan(sessionService.send.mock.invocationCallOrder[0] ?? 0);
    expect(
      sessionService.send.mock.calls.map(([id, , options]) => [id, options]),
    ).toEqual([
      ['s4', {workItemId: 'w4'}],
      ['whole', {workItemId: null}],
    ]);
  });

  it("sends nothing for a question the person added, or one that's refused", async () => {
    const {service, log, sent, graphRunner} = setup();
    await service.askQuestion('t1', {text: 'Who answers?'});
    await service.askQuestion(
      't1',
      {text: 'Which?', options: [{label: 'a'}]},
      {sessionId: 's3', workItemId: 'w3'},
    );
    log.length = 0;

    await service.answerQuestion('t1', 1, {text: 'Sam'});
    await expect(
      service.answerQuestion('t1', 2, {options: [5]}),
    ).rejects.toStrictEqual(new InvalidOptionError(2, 5));

    expect(log).toEqual([]);
    expect(sent).toEqual([]);
    expect(graphRunner.personActed).not.toHaveBeenCalled();
  });

  it("lists a work item's questions: the ones its agent asked", async () => {
    const {service} = setup();
    const by = (workItemId: string) => ({
      sessionId: workItemId === 'w3' ? 's3' : 's4',
      workItemId,
    });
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
});
