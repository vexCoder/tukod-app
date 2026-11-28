import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import type {Database} from '../../src/index';

const t = (minute: number) => new Date(Date.UTC(2026, 10, 28, 10, minute));

/**
 * What every database adapter must do. Each adapter runs this same suite, so
 * they all behave the same from core's side.
 */
export function describeDatabaseContract(
  name: string,
  open: () => Promise<Database>,
): void {
  describe(`${name} database`, () => {
    let db: Database;
    beforeEach(async () => {
      db = await open();
    });
    afterEach(async () => {
      await db.close();
    });

    const newProject = (name: string, path = `/work/${name}`) =>
      db.projects.createProject({
        name,
        path,
        baseBranch: 'dev',
        createdAt: t(0),
      });

    describe('projects', () => {
      it('creates a project and reads it back by id or by path', async () => {
        const project = await db.projects.createProject({
          name: 'tukod',
          path: '/work/tukod',
          baseBranch: 'dev',
          createdAt: t(0),
        });

        const expected = {
          id: project.id,
          name: 'tukod',
          path: '/work/tukod',
          baseBranch: 'dev',
          createdAt: t(0),
        };
        expect(project).toEqual(expected);
        expect(await db.projects.getProject(project.id)).toEqual(expected);
        expect(await db.projects.getProjectByPath('/work/tukod')).toEqual(
          expected,
        );
        expect(await db.projects.getProject('nope')).toBeNull();
        expect(await db.projects.getProjectByPath('/work/nope')).toBeNull();
      });

      it('lists projects by name, ignoring case', async () => {
        await newProject('LinkHQ');
        await newProject('basilisk');
        await newProject('Kit');

        expect((await db.projects.listProjects()).map(p => p.name)).toEqual([
          'basilisk',
          'Kit',
          'LinkHQ',
        ]);
      });

      it('refuses a second project at the same path', async () => {
        await newProject('one', '/work/app');

        await expect(newProject('two', '/work/app')).rejects.toBeInstanceOf(
          Error,
        );
        expect(await db.projects.listProjects()).toHaveLength(1);
      });

      it('renames a project', async () => {
        const {id} = await newProject('old');

        expect(await db.projects.updateProject(id, {name: 'new'})).toBe(true);
        expect((await db.projects.getProject(id))?.name).toBe('new');
        expect(await db.projects.updateProject('nope', {name: 'new'})).toBe(
          false,
        );
      });

      it('removes a project', async () => {
        const {id} = await newProject('app');
        await newProject('kept');

        expect(await db.projects.deleteProject(id)).toBe(true);
        expect(await db.projects.getProject(id)).toBeNull();
        expect((await db.projects.listProjects()).map(p => p.name)).toEqual([
          'kept',
        ]);
        expect(await db.projects.deleteProject(id)).toBe(false);
      });
    });
  });
}
