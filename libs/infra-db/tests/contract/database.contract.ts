import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import type {Database, Fact} from '../../src/index';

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
          facts: [],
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

      it("keeps a project's facts in their order", async () => {
        const {id} = await newProject('tukod');
        const facts: Fact[] = [
          {key: 'summary', label: 'Summary', value: 'Wraps agents', tagIds: []},
          {
            key: 'glance.language',
            label: 'Language',
            value: 'TypeScript',
            tagIds: [],
          },
          {
            key: 'command.test',
            label: 'test',
            value: 'pnpm test',
            tagIds: ['t1'],
          },
        ];

        expect(await db.projects.updateProject(id, {facts})).toBe(true);

        expect(await db.projects.getProject(id)).toMatchObject({
          name: 'tukod',
          facts,
        });
      });

      it('changes the facts in one step, so changes at once all land', async () => {
        const {id} = await newProject('tukod');
        const fact = (n: number): Fact => ({
          key: `glance.f${n}`,
          label: `F${n}`,
          value: String(n),
          tagIds: [],
        });

        const results = await Promise.all(
          [1, 2, 3, 4, 5].map(n =>
            db.projects.updateFacts(id, facts => [...facts, fact(n)]),
          ),
        );

        expect(results).toEqual([true, true, true, true, true]);
        expect((await db.projects.getProject(id))?.facts).toEqual([
          fact(1),
          fact(2),
          fact(3),
          fact(4),
          fact(5),
        ]);
        expect(await db.projects.updateFacts('nope', facts => facts)).toBe(
          false,
        );
      });

      it('takes its rules and tags with it when deleted', async () => {
        const {id} = await newProject('app');
        const rule = await db.rules.createRule({
          projectId: id,
          text: 'x',
          why: 'y',
        });
        const tag = await db.tags.createTag({projectId: id, name: 'db'});

        await db.projects.deleteProject(id);

        expect(await db.rules.getRule(rule.id)).toBeNull();
        expect(await db.tags.getTag(tag.id)).toBeNull();
      });
    });

    describe('rules', () => {
      it('adds each rule at the end of its project, and lists them in order', async () => {
        const app = await newProject('app');
        const other = await newProject('other');

        const first = await db.rules.createRule({
          projectId: app.id,
          text: 'Never call Xero',
          why: 'It is production',
        });
        await db.rules.createRule({
          projectId: other.id,
          text: 'Elsewhere',
          why: '-',
        });
        const second = await db.rules.createRule({
          projectId: app.id,
          text: 'Keep tests out of git',
          why: 'The repo is not ours',
        });

        expect(first).toEqual({
          id: first.id,
          projectId: app.id,
          text: 'Never call Xero',
          why: 'It is production',
          position: 1,
        });
        expect(second.position).toBe(2);
        expect(await db.rules.listRulesByProject(app.id)).toEqual([
          first,
          second,
        ]);
        expect(await db.rules.getRule(first.id)).toEqual(first);
        expect(await db.rules.getRule('nope')).toBeNull();
      });

      it('updates only what it is given', async () => {
        const app = await newProject('app');
        const rule = await db.rules.createRule({
          projectId: app.id,
          text: 'Old',
          why: 'Because',
        });

        expect(await db.rules.updateRule(rule.id, {why: 'Now this'})).toBe(
          true,
        );

        expect(await db.rules.getRule(rule.id)).toEqual({
          ...rule,
          why: 'Now this',
        });
        expect(await db.rules.updateRule('nope', {text: 'x'})).toBe(false);
      });

      it('deletes a rule', async () => {
        const app = await newProject('app');
        const rule = await db.rules.createRule({
          projectId: app.id,
          text: 'x',
          why: 'y',
        });

        expect(await db.rules.deleteRule(rule.id)).toBe(true);
        expect(await db.rules.listRulesByProject(app.id)).toEqual([]);
        expect(await db.rules.deleteRule(rule.id)).toBe(false);
      });

      it('refuses a rule for a project that does not exist', async () => {
        await expect(
          db.rules.createRule({projectId: 'nope', text: 'x', why: 'y'}),
        ).rejects.toBeInstanceOf(Error);
      });
    });

    describe('tags', () => {
      it('creates a tag and finds it by id or by name', async () => {
        const app = await newProject('app');

        const tag = await db.tags.createTag({
          projectId: app.id,
          name: 'db',
        });

        expect(tag).toEqual({id: tag.id, projectId: app.id, name: 'db'});
        expect(await db.tags.getTag(tag.id)).toEqual(tag);
        expect(await db.tags.getTagByName(app.id, 'db')).toEqual(tag);
        expect(await db.tags.getTagByName(app.id, 'ui')).toBeNull();
        expect(await db.tags.getTag('nope')).toBeNull();
      });

      it("lists a project's tags by name, ignoring case", async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        await db.tags.createTag({projectId: app.id, name: 'UI'});
        await db.tags.createTag({projectId: app.id, name: 'db'});
        await db.tags.createTag({projectId: other.id, name: 'api'});

        expect(
          (await db.tags.listTagsByProject(app.id)).map(tag => tag.name),
        ).toEqual(['db', 'UI']);
      });

      it('refuses a name its project already has, but not one another project has', async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        await db.tags.createTag({projectId: app.id, name: 'db'});

        await expect(
          db.tags.createTag({projectId: app.id, name: 'db'}),
        ).rejects.toBeInstanceOf(Error);
        await expect(
          db.tags.createTag({projectId: other.id, name: 'db'}),
        ).resolves.toMatchObject({name: 'db'});
      });

      it('renames a tag', async () => {
        const app = await newProject('app');
        const tag = await db.tags.createTag({
          projectId: app.id,
          name: 'db',
        });

        expect(await db.tags.updateTag(tag.id, {name: 'database'})).toBe(true);
        expect((await db.tags.getTag(tag.id))?.name).toBe('database');
        expect(await db.tags.updateTag('nope', {name: 'x'})).toBe(false);
      });

      it("takes a deleted tag off its project's facts, and only those", async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        const dbTag = await db.tags.createTag({
          projectId: app.id,
          name: 'db',
        });
        const uiTag = await db.tags.createTag({
          projectId: app.id,
          name: 'ui',
        });
        const fact = (tagIds: string[]): Fact => ({
          key: 'folder.x',
          label: 'x/',
          value: 'x',
          tagIds,
        });
        await db.projects.updateProject(app.id, {
          facts: [fact([dbTag.id, uiTag.id]), fact([dbTag.id])],
        });
        await db.projects.updateProject(other.id, {facts: [fact([dbTag.id])]});

        expect(await db.tags.deleteTag(dbTag.id)).toBe(true);

        expect((await db.projects.getProject(app.id))?.facts).toEqual([
          fact([uiTag.id]),
          fact([]),
        ]);
        expect((await db.projects.getProject(other.id))?.facts).toEqual([
          fact([dbTag.id]),
        ]);
        expect(await db.tags.getTag(dbTag.id)).toBeNull();
        expect(await db.tags.deleteTag(dbTag.id)).toBe(false);
      });
    });
  });
}
