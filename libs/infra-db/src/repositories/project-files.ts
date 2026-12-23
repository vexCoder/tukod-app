import {randomUUID} from 'node:crypto';
import {asc, eq} from 'drizzle-orm';
import type {ProjectFileRecord, ProjectFileRepository} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleProjectFileRepository implements ProjectFileRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createFile(
    file: Pick<ProjectFileRecord, 'projectId' | 'path'>,
  ): Promise<ProjectFileRecord> {
    const {projectFiles} = this.ctx.tables;
    const now = new Date();
    const record: ProjectFileRecord = {
      id: randomUUID(),
      ...file,
      createdAt: now,
      updatedAt: now,
    };
    await this.ctx.transaction(db => db.insert(projectFiles).values(record));
    return record;
  }

  async getFile(id: string): Promise<ProjectFileRecord | null> {
    const {projectFiles} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(projectFiles)
      .where(eq(projectFiles.id, id))
      .limit(1);
    return row ?? null;
  }

  listFilesByProject(projectId: string): Promise<ProjectFileRecord[]> {
    const {projectFiles} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(projectFiles)
      .where(eq(projectFiles.projectId, projectId))
      .orderBy(asc(projectFiles.path));
  }

  async deleteFile(id: string): Promise<boolean> {
    const {projectFiles} = this.ctx.tables;
    // Its versions go with it, by their foreign key.
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(projectFiles)
        .where(eq(projectFiles.id, id))
        .returning({id: projectFiles.id}),
    );
    return deleted.length > 0;
  }
}
