import {randomUUID} from 'node:crypto';
import {asc, eq, sql} from 'drizzle-orm';
import type {
  Fact,
  NewProject,
  ProjectChanges,
  ProjectRecord,
  ProjectRepository,
} from '../types';
import type {RepositoryContext} from './context';

export class DrizzleProjectRepository implements ProjectRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async createProject(project: NewProject): Promise<ProjectRecord> {
    const {projects} = this.ctx.tables;
    const record: ProjectRecord = {id: randomUUID(), ...project, facts: []};
    await this.ctx.transaction(db => db.insert(projects).values(record));
    return record;
  }

  async getProject(id: string): Promise<ProjectRecord | null> {
    const {projects} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);
    return row ?? null;
  }

  async getProjectByPath(path: string): Promise<ProjectRecord | null> {
    const {projects} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select()
      .from(projects)
      .where(eq(projects.path, path))
      .limit(1);
    return row ?? null;
  }

  listProjects(): Promise<ProjectRecord[]> {
    const {projects} = this.ctx.tables;
    return this.ctx.db
      .select()
      .from(projects)
      .orderBy(sql`lower(${projects.name})`, asc(projects.id));
  }

  async updateProject(id: string, changes: ProjectChanges): Promise<boolean> {
    const {projects} = this.ctx.tables;
    if (Object.keys(changes).length === 0) {
      return (await this.getProject(id)) !== null;
    }
    const updated = await this.ctx.transaction(db =>
      db
        .update(projects)
        .set(changes)
        .where(eq(projects.id, id))
        .returning({id: projects.id}),
    );
    return updated.length > 0;
  }

  async updateFacts(
    id: string,
    change: (facts: Fact[]) => Fact[],
  ): Promise<boolean> {
    const {projects} = this.ctx.tables;
    return this.ctx.transaction(async db => {
      const [project] = await db
        .select({facts: projects.facts})
        .from(projects)
        .where(eq(projects.id, id));
      if (!project) return false;
      await db
        .update(projects)
        .set({facts: change(project.facts)})
        .where(eq(projects.id, id));
      return true;
    });
  }

  async deleteProject(id: string): Promise<boolean> {
    const {projects} = this.ctx.tables;
    const deleted = await this.ctx.transaction(db =>
      db
        .delete(projects)
        .where(eq(projects.id, id))
        .returning({id: projects.id}),
    );
    return deleted.length > 0;
  }
}
