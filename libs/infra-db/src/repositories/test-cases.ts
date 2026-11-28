import {randomUUID} from 'node:crypto';
import {and, asc, eq, max} from 'drizzle-orm';
import type {
  NewTestCase,
  TestCaseChanges,
  TestCaseRecord,
  TestCaseRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleTestCaseRepository implements TestCaseRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  createTestCase(testCase: NewTestCase): Promise<TestCaseRecord> {
    const {testCases} = this.ctx.tables;
    // Numbered in the same transaction, so two at once can't share a number.
    return this.ctx.transaction(async db => {
      const [last] = await db
        .select({number: max(testCases.number)})
        .from(testCases)
        .where(eq(testCases.workItemId, testCase.workItemId));
      const now = new Date();
      const record: TestCaseRecord = {
        id: randomUUID(),
        ...testCase,
        number: (last?.number ?? 0) + 1,
        status: 'untested',
        note: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(testCases).values(record);
      return record;
    });
  }

  async getTestCaseByNumber(
    workItemId: string,
    number: number,
  ): Promise<TestCaseRecord | null> {
    const {testCases} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(testCases)
      .where(
        and(eq(testCases.workItemId, workItemId), eq(testCases.number, number)),
      )
      .limit(1);
    return row ?? null;
  }

  listTestCasesByWorkItem(workItemId: string): Promise<TestCaseRecord[]> {
    const {testCases} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(testCases)
      .where(eq(testCases.workItemId, workItemId))
      .orderBy(asc(testCases.number));
  }

  async updateTestCase(id: string, changes: TestCaseChanges): Promise<boolean> {
    const {testCases} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(testCases)
        .set({...changes, updatedAt: new Date()})
        .where(eq(testCases.id, id))
        .returning({id: testCases.id}),
    );
    return updated.length > 0;
  }

  async deleteTestCase(id: string): Promise<boolean> {
    const {testCases} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(testCases)
        .where(eq(testCases.id, id))
        .returning({id: testCases.id}),
    );
    return deleted.length > 0;
  }
}
