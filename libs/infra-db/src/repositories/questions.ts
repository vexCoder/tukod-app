import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {
  NewQuestion,
  QuestionChanges,
  QuestionRecord,
  QuestionRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleQuestionRepository implements QuestionRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createQuestion(question: NewQuestion): Promise<QuestionRecord> {
    const {questions} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(questions.number)})
        .from(questions)
        .where(eq(questions.taskId, question.taskId));
      const now = new Date();
      const record: QuestionRecord = {
        id: randomUUID(),
        ...question,
        number: (last?.number ?? 0) + 1,
        chosenOptions: [],
        customAnswer: null,
        answeredAt: null,
        skippedAt: null,
        toldAnswer: null,
        workItemId: question.workItemId ?? null,
        sessionId: question.sessionId ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(questions).values(record);
      return record;
    });
  }

  async getQuestion(id: string): Promise<QuestionRecord | null> {
    const {questions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(questions)
      .where(eq(questions.id, id))
      .limit(1);
    return row ?? null;
  }

  async getQuestionByNumber(
    taskId: string,
    number: number,
  ): Promise<QuestionRecord | null> {
    const {questions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(questions)
      .where(and(eq(questions.taskId, taskId), eq(questions.number, number)))
      .limit(1);
    return row ?? null;
  }

  listQuestionsByTask(taskId: string): Promise<QuestionRecord[]> {
    const {questions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(questions)
      .where(eq(questions.taskId, taskId))
      .orderBy(asc(questions.number));
  }

  listQuestionsByWorkItem(workItemId: string): Promise<QuestionRecord[]> {
    const {questions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(questions)
      .where(eq(questions.workItemId, workItemId))
      .orderBy(asc(questions.number));
  }

  listQuestionsBySession(sessionId: string): Promise<QuestionRecord[]> {
    const {questions} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(questions)
      .where(eq(questions.sessionId, sessionId))
      .orderBy(asc(questions.createdAt), asc(questions.number));
  }

  async updateQuestion(id: string, changes: QuestionChanges): Promise<boolean> {
    const {questions} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(questions)
        .set({...changes, updatedAt: new Date()})
        .where(eq(questions.id, id))
        .returning({id: questions.id}),
    );
    return updated.length > 0;
  }

  async deleteQuestion(id: string): Promise<boolean> {
    const {questions} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(questions)
        .where(eq(questions.id, id))
        .returning({id: questions.id}),
    );
    return deleted.length > 0;
  }
}
