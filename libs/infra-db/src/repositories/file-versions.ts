import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {
  FileVersionChanges,
  FileVersionInfo,
  FileVersionRecord,
  FileVersionRepository,
  NewFileVersion,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleFileVersionRepository implements FileVersionRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createVersion(version: NewFileVersion): Promise<FileVersionRecord> {
    const {fileVersions} = this.ctx.tables;
    const now = new Date();
    const record = {
      id: randomUUID(),
      ...version,
      content: Buffer.from(version.content),
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(fileVersions).values(record));
    return record;
  }

  async getVersion(id: string): Promise<FileVersionRecord | null> {
    const {fileVersions} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(fileVersions)
      .where(eq(fileVersions.id, id))
      .limit(1);
    return row ?? null;
  }

  listVersionsByFile(fileId: string): Promise<FileVersionInfo[]> {
    const {fileVersions} = this.ctx.tables;
    return this.ctx.db
      .select({
        id: fileVersions.id,
        fileId: fileVersions.fileId,
        name: fileVersions.name,
        size: sql<number>`length(${fileVersions.content})`.mapWith(Number),
        createdAt: fileVersions.createdAt,
        updatedAt: fileVersions.updatedAt,
      })
      .from(fileVersions)
      .where(eq(fileVersions.fileId, fileId))
      .orderBy(sql`lower(${fileVersions.name})`, asc(fileVersions.id));
  }

  async updateVersion(
    id: string,
    {name, content}: FileVersionChanges,
  ): Promise<boolean> {
    const {fileVersions} = this.ctx.tables;
    const updated = await this.ctx.transaction(db =>
      db
        .update(fileVersions)
        .set({
          ...(name !== undefined && {name}),
          ...(content !== undefined && {content: Buffer.from(content)}),
          updatedAt: new Date(),
        })
        .where(eq(fileVersions.id, id))
        .returning({id: fileVersions.id}),
    );
    return updated.length > 0;
  }

  async deleteVersion(id: string): Promise<boolean> {
    const {fileVersions} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(fileVersions)
        .where(eq(fileVersions.id, id))
        .returning({id: fileVersions.id}),
    );
    return deleted.length > 0;
  }
}
