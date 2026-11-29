import type {
  NewQuestion,
  QuestionRecord,
  QuestionRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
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
  ...stamped,
};

/** Mocks that answer the way the real repositories do: `t1` is the only task. */
function setup() {
  let questions: QuestionRecord[] = [];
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
  // QuestionService only uses these methods, so only those are mocked.
  const service = new QuestionService({
    taskRepository: taskRepository as unknown as TaskRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
  });
  return {service, questionRepository, questions: () => questions};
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
