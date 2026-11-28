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

      it('takes its facts, tags and their links with it when deleted', async () => {
        const {id} = await newProject('app');
        const tag = await db.tags.createTag({projectId: id, name: 'db'});
        await db.facts.upsertFact({
          projectId: id,
          key: 'rule.no-xero',
          label: 'Never call Xero',
          value: "It's production",
          tagIds: [tag.id],
        });

        await db.projects.deleteProject(id);

        expect(await db.facts.listFactsByProject(id)).toEqual([]);
        expect(await db.tags.getTag(tag.id)).toBeNull();
      });
    });

    describe('facts', () => {
      const fact = (projectId: string, key: string, tagIds: string[] = []) => ({
        projectId,
        key,
        label: key,
        value: `${key} value`,
        tagIds,
      });

      it('adds each fact at the end of its project, and lists them in order', async () => {
        const app = await newProject('app');
        const other = await newProject('other');

        const summary = await db.facts.upsertFact({
          projectId: app.id,
          key: 'summary',
          label: 'Summary',
          value: 'Wraps agents',
          tagIds: [],
        });
        await db.facts.upsertFact(fact(other.id, 'summary'));
        const rule = await db.facts.upsertFact(fact(app.id, 'rule.no-xero'));

        expect(summary).toEqual({
          id: summary.id,
          projectId: app.id,
          key: 'summary',
          label: 'Summary',
          value: 'Wraps agents',
          tagIds: [],
          position: 1,
        });
        expect(rule.position).toBe(2);
        expect(await db.facts.listFactsByProject(app.id)).toEqual([
          summary,
          rule,
        ]);
        expect(await db.facts.getFactByKey(app.id, 'summary')).toEqual(summary);
        expect(await db.facts.getFactByKey(app.id, 'nope')).toBeNull();
      });

      it('replaces the fact with the same key, in its place', async () => {
        const app = await newProject('app');
        const first = await db.facts.upsertFact(fact(app.id, 'command.test'));
        await db.facts.upsertFact(fact(app.id, 'summary'));

        const replaced = await db.facts.upsertFact({
          ...fact(app.id, 'command.test'),
          value: 'pnpm test',
        });

        expect(replaced).toEqual({...first, value: 'pnpm test'});
        expect(
          (await db.facts.listFactsByProject(app.id)).map(f => [
            f.key,
            f.value,
          ]),
        ).toEqual([
          ['command.test', 'pnpm test'],
          ['summary', 'summary value'],
        ]);
      });

      it('keeps its tags in the order given, and replaces them with the fact', async () => {
        const app = await newProject('app');
        const ui = await db.tags.createTag({projectId: app.id, name: 'ui'});
        const dbTag = await db.tags.createTag({projectId: app.id, name: 'db'});

        await db.facts.upsertFact(
          fact(app.id, 'folder.web', [ui.id, dbTag.id]),
        );
        expect(
          (await db.facts.getFactByKey(app.id, 'folder.web'))?.tagIds,
        ).toEqual([ui.id, dbTag.id]);

        await db.facts.upsertFact(fact(app.id, 'folder.web', [dbTag.id]));
        expect(
          (await db.facts.getFactByKey(app.id, 'folder.web'))?.tagIds,
        ).toEqual([dbTag.id]);
      });

      it('writes each change whole, so changes at once all land', async () => {
        const app = await newProject('app');

        await Promise.all(
          [1, 2, 3, 4, 5].map(n =>
            db.facts.upsertFact(fact(app.id, `glance.f${n}`)),
          ),
        );

        expect(
          (await db.facts.listFactsByProject(app.id)).map(f => f.position),
        ).toEqual([1, 2, 3, 4, 5]);
      });

      it('deletes a fact, with its tag links, and keeps the tags', async () => {
        const app = await newProject('app');
        const dbTag = await db.tags.createTag({projectId: app.id, name: 'db'});
        const {id} = await db.facts.upsertFact(
          fact(app.id, 'summary', [dbTag.id]),
        );

        expect(await db.facts.deleteFact(id)).toBe(true);
        expect(await db.facts.listFactsByProject(app.id)).toEqual([]);
        expect(await db.facts.deleteFact(id)).toBe(false);
        expect(await db.tags.listTagsByProject(app.id)).toEqual([dbTag]);
      });

      it('refuses a fact for a project that does not exist', async () => {
        await expect(
          db.facts.upsertFact(fact('nope', 'summary')),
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

      it('takes a deleted tag off every fact that has it', async () => {
        const app = await newProject('app');
        const dbTag = await db.tags.createTag({projectId: app.id, name: 'db'});
        const uiTag = await db.tags.createTag({projectId: app.id, name: 'ui'});
        await db.facts.upsertFact({
          projectId: app.id,
          key: 'folder.web',
          label: 'web/',
          value: 'x',
          tagIds: [dbTag.id, uiTag.id],
        });

        expect(await db.tags.deleteTag(dbTag.id)).toBe(true);

        expect(
          (await db.facts.getFactByKey(app.id, 'folder.web'))?.tagIds,
        ).toEqual([uiTag.id]);
        expect(await db.tags.getTag(dbTag.id)).toBeNull();
        expect(await db.tags.deleteTag(dbTag.id)).toBe(false);
      });
    });

    describe('sessions', () => {
      it("creates a project's session and finds it again", async () => {
        const app = await newProject('app');

        const session = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });

        expect(session).toEqual({
          id: session.id,
          projectId: app.id,
          agent: 'claude-code',
          agentSessionId: null,
          createdAt: t(1),
        });
        expect(await db.sessions.getSession(session.id)).toEqual(session);
        expect(await db.sessions.getSessionByProject(app.id)).toEqual(session);
        expect(await db.sessions.getSession('nope')).toBeNull();
        expect(
          await db.sessions.getSessionByProject((await newProject('other')).id),
        ).toBeNull();
      });

      it("keeps the agent's own id once it has one", async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });

        expect(
          await db.sessions.updateSession(id, {agentSessionId: 'acp-1'}),
        ).toBe(true);
        expect((await db.sessions.getSession(id))?.agentSessionId).toBe(
          'acp-1',
        );
        expect(
          await db.sessions.updateSession('nope', {agentSessionId: 'x'}),
        ).toBe(false);
      });

      it('logs events in order, numbered per session', async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(2),
        });

        const prompt = await db.sessionEvents.createEvent({
          sessionId: one.id,
          at: t(3),
          type: 'prompt',
          data: {text: 'Add a rule'},
        });
        await db.sessionEvents.createEvent({
          sessionId: two.id,
          at: t(3),
          type: 'prompt',
          data: {text: 'x'},
        });
        const reply = await db.sessionEvents.createEvent({
          sessionId: one.id,
          at: t(4),
          type: 'message',
          data: {text: 'Done.', messageId: null},
        });

        expect(prompt).toEqual({
          id: prompt.id,
          sessionId: one.id,
          seq: 1,
          at: t(3),
          type: 'prompt',
          data: {text: 'Add a rule'},
        });
        expect(await db.sessionEvents.listEventsBySession(one.id)).toEqual([
          prompt,
          reply,
        ]);
        expect(reply.seq).toBe(2);
      });

      it('numbers events added at once without gaps or repeats', async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });

        await Promise.all(
          Array.from({length: 10}, (_, n) =>
            db.sessionEvents.createEvent({
              sessionId: id,
              at: t(n),
              type: 'message',
              data: {n},
            }),
          ),
        );

        expect(
          (await db.sessionEvents.listEventsBySession(id)).map(e => e.seq),
        ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      });

      it("lists only a session's events after a position, in order", async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(2),
        });
        for (const sessionId of [one.id, two.id, one.id, one.id, two.id]) {
          await db.sessionEvents.createEvent({
            sessionId,
            at: t(3),
            type: 'message',
            data: {},
          });
        }

        expect(
          (await db.sessionEvents.listEventsBySession(one.id, 1)).map(e => [
            e.sessionId,
            e.seq,
          ]),
        ).toEqual([
          [one.id, 2],
          [one.id, 3],
        ]);
        expect(await db.sessionEvents.listEventsBySession(one.id, 3)).toEqual(
          [],
        );
        expect(
          (await db.sessionEvents.listEventsBySession(one.id, 0)).length,
        ).toBe(3);
      });

      it('goes with its project, events and all', async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
          createdAt: t(1),
        });
        await db.sessionEvents.createEvent({
          sessionId: id,
          at: t(2),
          type: 'prompt',
          data: {},
        });

        await db.projects.deleteProject(app.id);

        expect(await db.sessions.getSession(id)).toBeNull();
        expect(await db.sessionEvents.listEventsBySession(id)).toEqual([]);
      });
    });
  });
}
