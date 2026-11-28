import {randomUUID} from 'node:crypto';
import {asc, eq, inArray} from 'drizzle-orm';
import type {
  FileChangeRecord,
  ToolCallRecord,
  ToolCallState,
  ToolCallStore,
} from '../types';
import type {RepositoryContext} from './context';

export class ToolCallRepository implements ToolCallStore {
  constructor(private readonly ctx: RepositoryContext) {}

  async save(call: ToolCallState): Promise<string> {
    const {toolCalls, fileChanges} = this.ctx.tables;
    const {changes, ...fields} = call;
    // The call and its file changes are written together, or not at all.
    return this.ctx.transaction(async db => {
      const [saved] = await db
        .insert(toolCalls)
        .values({id: randomUUID(), ...fields})
        .onConflictDoUpdate({
          target: [toolCalls.turnId, toolCalls.callId],
          set: fields,
        })
        .returning({id: toolCalls.id});
      const id = saved!.id;

      await db.delete(fileChanges).where(eq(fileChanges.toolCallId, id));
      if (changes.length > 0) {
        await db.insert(fileChanges).values(
          changes.map((change, position) => ({
            toolCallId: id,
            position,
            ...change,
          })),
        );
      }
      return id;
    });
  }

  async listByTurn(turnId: string): Promise<ToolCallRecord[]> {
    const {toolCalls} = this.ctx.tables;
    const rows = await this.ctx.db
      .select()
      .from(toolCalls)
      .where(eq(toolCalls.turnId, turnId))
      .orderBy(asc(toolCalls.startedAt), asc(toolCalls.id));
    return this.withChanges(rows);
  }

  async listByFile(path: string): Promise<ToolCallRecord[]> {
    const {toolCalls, fileChanges} = this.ctx.tables;
    const touching = this.ctx.db
      .selectDistinct({id: fileChanges.toolCallId})
      .from(fileChanges)
      .where(eq(fileChanges.path, path));
    const rows = await this.ctx.db
      .select()
      .from(toolCalls)
      .where(inArray(toolCalls.id, touching))
      .orderBy(asc(toolCalls.startedAt), asc(toolCalls.id));
    return this.withChanges(rows);
  }

  private async withChanges(
    rows: Array<Omit<ToolCallRecord, 'changes'>>,
  ): Promise<ToolCallRecord[]> {
    if (rows.length === 0) return [];
    const {fileChanges} = this.ctx.tables;
    const changes = await this.ctx.db
      .select()
      .from(fileChanges)
      .where(
        inArray(
          fileChanges.toolCallId,
          rows.map(row => row.id),
        ),
      )
      .orderBy(asc(fileChanges.toolCallId), asc(fileChanges.position));

    const byCall = new Map<string, FileChangeRecord[]>();
    for (const {toolCallId, path, oldText, newText} of changes) {
      const list = byCall.get(toolCallId) ?? [];
      list.push({path, oldText, newText});
      byCall.set(toolCallId, list);
    }
    return rows.map(row => ({...row, changes: byCall.get(row.id) ?? []}));
  }
}
