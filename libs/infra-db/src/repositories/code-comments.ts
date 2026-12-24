import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {
  CodeCommentChanges,
  CodeCommentRecord,
  CodeCommentRepository,
  NewCodeComment,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleCodeCommentRepository implements CodeCommentRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createComment(comment: NewCodeComment): Promise<CodeCommentRecord> {
    const {codeComments} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(codeComments.number)})
        .from(codeComments)
        .where(eq(codeComments.taskId, comment.taskId));
      const now = new Date();
      const record: CodeCommentRecord = {
        id: randomUUID(),
        ...comment,
        number: (last?.number ?? 0) + 1,
        askedAt: null,
        doneAt: null,
        outcome: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(codeComments).values(record);
      return record;
    });
  }

  async getCommentByNumber(
    taskId: string,
    number: number,
  ): Promise<CodeCommentRecord | null> {
    const {codeComments} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(codeComments)
      .where(
        and(eq(codeComments.taskId, taskId), eq(codeComments.number, number)),
      )
      .limit(1);
    return row ?? null;
  }

  listCommentsByTask(taskId: string): Promise<CodeCommentRecord[]> {
    const {codeComments} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(codeComments)
      .where(eq(codeComments.taskId, taskId))
      .orderBy(asc(codeComments.number));
  }

  async updateComment(
    id: string,
    changes: CodeCommentChanges,
  ): Promise<boolean> {
    const {codeComments} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(codeComments)
        .set({...changes, updatedAt: new Date()})
        .where(eq(codeComments.id, id))
        .returning({id: codeComments.id}),
    );
    return updated.length > 0;
  }

  async deleteComment(id: string): Promise<boolean> {
    const {codeComments} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(codeComments)
        .where(eq(codeComments.id, id))
        .returning({id: codeComments.id}),
    );
    return deleted.length > 0;
  }
}
