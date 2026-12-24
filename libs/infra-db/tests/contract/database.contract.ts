import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {
  Database,
  NewColumn,
  NewWorkflowAgent,
  NewWorkflowNode,
  WorkflowShape,
} from '../../src/index';

const t = (minute: number) => new Date(Date.UTC(2026, 10, 28, 10, minute));

/** Moves the clock the repositories read to `minute`. */
const clockAt = (minute: number) => vi.setSystemTime(t(minute));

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
      vi.useFakeTimers({toFake: ['Date']});
      clockAt(0);
      db = await open();
    });
    afterEach(async () => {
      await db.close();
      vi.useRealTimers();
    });

    const newProject = (name: string, path = `/work/${name}`) =>
      db.projects.createProject({
        name,
        key: name.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        path,
        baseBranch: 'dev',
      });

    /** A not-started gray column of a workflow. */
    const column = (
      workflowId: string,
      name: string,
      changes: Partial<NewColumn> = {},
    ): NewColumn => ({
      workflowId,
      name,
      category: 'unstarted',
      color: 'gray',
      ...changes,
    });

    /** A named agent of a workflow: Claude Code in auto. */
    const agent = (
      workflowId: string,
      name: string,
      changes: Partial<NewWorkflowAgent> = {},
    ): NewWorkflowAgent => ({
      workflowId,
      name,
      agent: 'claude-code',
      mode: 'auto',
      model: null,
      effort: null,
      instructions: '',
      autoCompact: null,
      ...changes,
    });

    /** A node of a workflow's graph, at the canvas's corner. */
    const node = (
      workflowId: string,
      type: string,
      changes: Partial<NewWorkflowNode> = {},
    ): NewWorkflowNode => ({
      workflowId,
      kind: 'event',
      type,
      config: {},
      x: 0,
      y: 0,
      ...changes,
    });

    /** A project on a workflow of Todo and Done, with a task in Todo. */
    const newTask = async (title = 'Sessions', repo = `app-${title}`) => {
      const board = await db.workflows.createWorkflow({name: 'Board'});
      const columns = [
        await db.columns.createColumn(column(board.id, 'Todo')),
        await db.columns.createColumn(
          column(board.id, 'Done', {category: 'done'}),
        ),
      ];
      const project = await newProject(repo);
      await db.projects.updateProject(project.id, {workflowId: board.id});
      const task = await db.tasks.createTask({
        projectId: project.id,
        title,
        overview: 'Talk to the agent',
        scope: [
          {
            number: 1,
            scope: 'api',
            module: 'auth/',
            changes: 'Adds sessions',
            impact: 'low',
            notes: '',
          },
        ],
        leftOut: 'No UI',
        type: 'feat',
        columnId: columns[0]?.id as string,
      });
      return {project, columns, task, board};
    };

    describe('projects', () => {
      it('creates a project, stamped now, and reads it back by id or by path', async () => {
        const project = await db.projects.createProject({
          name: 'tukod',
          key: 'TUK',
          path: '/work/tukod',
          baseBranch: 'dev',
        });

        const expected = {
          id: project.id,
          name: 'tukod',
          key: 'TUK',
          path: '/work/tukod',
          folders: [],
          baseBranch: 'dev',
          createdAt: t(0),
          workflowId: null,
          updatedAt: t(0),
        };
        expect(project).toEqual(expected);
        expect(await db.projects.getProject(project.id)).toEqual(expected);
        expect(await db.projects.getProjectByPath('/work/tukod')).toEqual(
          expected,
        );
        expect(await db.projects.getProjectByKey('TUK')).toEqual(expected);
        expect(await db.projects.getProjectByKey('NOPE')).toBeNull();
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

      it('refuses a second project with the same key', async () => {
        await db.projects.createProject({
          name: 'one',
          key: 'APP',
          path: '/work/one',
          baseBranch: 'dev',
        });

        await expect(
          db.projects.createProject({
            name: 'two',
            key: 'APP',
            path: '/work/two',
            baseBranch: 'dev',
          }),
        ).rejects.toBeInstanceOf(Error);
        expect(await db.projects.listProjects()).toHaveLength(1);
      });

      it('renames a project, and stamps when', async () => {
        const {id} = await newProject('old');
        clockAt(5);

        expect(await db.projects.updateProject(id, {name: 'new'})).toBe(true);
        expect(await db.projects.getProject(id)).toMatchObject({
          name: 'new',
          createdAt: t(0),
          updatedAt: t(5),
        });
        expect(await db.projects.updateProject('nope', {name: 'new'})).toBe(
          false,
        );
      });

      it('makes a project with the other folders it is given, in order', async () => {
        const project = await db.projects.createProject({
          name: 'app',
          key: 'APP',
          path: '/work/app',
          baseBranch: 'dev',
          folders: ['/work/docs', '/work/api'],
        });

        expect(project.folders).toEqual(['/work/docs', '/work/api']);
        expect((await db.projects.getProject(project.id))?.folders).toEqual([
          '/work/docs',
          '/work/api',
        ]);
      });

      it('keeps the other folders its agents may work in, in order, none at first', async () => {
        const {id, folders} = await newProject('app');
        clockAt(6);

        expect(folders).toEqual([]);
        expect(
          await db.projects.updateProject(id, {
            folders: ['/work/docs', '/work/api'],
          }),
        ).toBe(true);
        expect(await db.projects.getProject(id)).toMatchObject({
          name: 'app',
          folders: ['/work/docs', '/work/api'],
          updatedAt: t(6),
        });
        await db.projects.updateProject(id, {folders: []});
        expect((await db.projects.getProject(id))?.folders).toEqual([]);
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

      it('takes everything of the project with it when deleted', async () => {
        const {project, task, board} = await newTask();
        const label = await db.labels.createLabel({
          projectId: project.id,
          name: 'db',
        });
        await db.facts.upsertFact({
          projectId: project.id,
          key: 'rule.no-xero',
          label: 'Never call Xero',
          value: "It's production",
          labelIds: [label.id],
        });

        await db.projects.deleteProject(project.id);

        expect(await db.facts.listFactsByProject(project.id)).toEqual([]);
        expect(await db.labels.getLabel(label.id)).toBeNull();
        // Its workflow isn't its own: other projects may be on it.
        expect(await db.workflows.getWorkflow(board.id)).not.toBeNull();
        expect(await db.tasks.getTask(task.id)).toBeNull();
      });
    });

    describe('facts', () => {
      const fact = (
        projectId: string,
        key: string,
        labelIds: string[] = [],
      ) => ({
        projectId,
        key,
        label: key,
        value: `${key} value`,
        labelIds,
      });

      it('adds each fact at the end of its project, and lists them in order', async () => {
        const app = await newProject('app');
        const other = await newProject('other');

        const summary = await db.facts.upsertFact({
          projectId: app.id,
          key: 'summary',
          label: 'Summary',
          value: 'Wraps agents',
          labelIds: [],
        });
        await db.facts.upsertFact(fact(other.id, 'summary'));
        const rule = await db.facts.upsertFact(fact(app.id, 'rule.no-xero'));

        expect(summary).toEqual({
          id: summary.id,
          projectId: app.id,
          key: 'summary',
          label: 'Summary',
          value: 'Wraps agents',
          labelIds: [],
          position: 1,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(rule.position).toBe(2);
        expect(await db.facts.listFactsByProject(app.id)).toEqual([
          summary,
          rule,
        ]);
        expect(await db.facts.getFactByKey(app.id, 'summary')).toEqual(summary);
        expect(await db.facts.getFactByKey(app.id, 'nope')).toBeNull();
      });

      it('replaces the fact with the same key, in its place, keeping when it was made', async () => {
        const app = await newProject('app');
        const first = await db.facts.upsertFact(fact(app.id, 'command.test'));
        await db.facts.upsertFact(fact(app.id, 'summary'));
        clockAt(7);

        const replaced = await db.facts.upsertFact({
          ...fact(app.id, 'command.test'),
          value: 'pnpm test',
        });

        const expected = {...first, value: 'pnpm test', updatedAt: t(7)};
        expect(replaced).toEqual(expected);
        expect(await db.facts.getFactByKey(app.id, 'command.test')).toEqual(
          expected,
        );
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

      it('keeps its labels in the order given, and replaces them with the fact', async () => {
        const app = await newProject('app');
        const ui = await db.labels.createLabel({projectId: app.id, name: 'ui'});
        const dbLabel = await db.labels.createLabel({
          projectId: app.id,
          name: 'db',
        });

        await db.facts.upsertFact(
          fact(app.id, 'folder.web', [ui.id, dbLabel.id]),
        );
        expect(
          (await db.facts.getFactByKey(app.id, 'folder.web'))?.labelIds,
        ).toEqual([ui.id, dbLabel.id]);

        await db.facts.upsertFact(fact(app.id, 'folder.web', [dbLabel.id]));
        expect(
          (await db.facts.getFactByKey(app.id, 'folder.web'))?.labelIds,
        ).toEqual([dbLabel.id]);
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

      it('deletes a fact, with its label links, and keeps the labels', async () => {
        const app = await newProject('app');
        const dbLabel = await db.labels.createLabel({
          projectId: app.id,
          name: 'db',
        });
        const {id} = await db.facts.upsertFact(
          fact(app.id, 'summary', [dbLabel.id]),
        );

        expect(await db.facts.deleteFact(id)).toBe(true);
        expect(await db.facts.listFactsByProject(app.id)).toEqual([]);
        expect(await db.facts.deleteFact(id)).toBe(false);
        expect(await db.labels.listLabelsByProject(app.id)).toEqual([dbLabel]);
      });

      it('refuses a fact for a project that does not exist', async () => {
        await expect(
          db.facts.upsertFact(fact('nope', 'summary')),
        ).rejects.toBeInstanceOf(Error);
      });
    });

    describe('labels', () => {
      it('creates a label and finds it by id or by name', async () => {
        const app = await newProject('app');

        const label = await db.labels.createLabel({
          projectId: app.id,
          name: 'db',
        });

        expect(label).toEqual({
          id: label.id,
          projectId: app.id,
          name: 'db',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.labels.getLabel(label.id)).toEqual(label);
        expect(await db.labels.getLabelByName(app.id, 'db')).toEqual(label);
        expect(await db.labels.getLabelByName(app.id, 'ui')).toBeNull();
        expect(await db.labels.getLabel('nope')).toBeNull();
      });

      it("lists a project's labels by name, ignoring case", async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        await db.labels.createLabel({projectId: app.id, name: 'UI'});
        await db.labels.createLabel({projectId: app.id, name: 'db'});
        await db.labels.createLabel({projectId: other.id, name: 'api'});

        expect(
          (await db.labels.listLabelsByProject(app.id)).map(
            label => label.name,
          ),
        ).toEqual(['db', 'UI']);
      });

      it('refuses a name its project already has, but not one another project has', async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        await db.labels.createLabel({projectId: app.id, name: 'db'});

        await expect(
          db.labels.createLabel({projectId: app.id, name: 'db'}),
        ).rejects.toBeInstanceOf(Error);
        await expect(
          db.labels.createLabel({projectId: other.id, name: 'db'}),
        ).resolves.toMatchObject({name: 'db'});
      });

      it('renames a label, and stamps when', async () => {
        const app = await newProject('app');
        const label = await db.labels.createLabel({
          projectId: app.id,
          name: 'db',
        });
        clockAt(3);

        expect(await db.labels.updateLabel(label.id, {name: 'database'})).toBe(
          true,
        );
        expect(await db.labels.getLabel(label.id)).toMatchObject({
          name: 'database',
          createdAt: t(0),
          updatedAt: t(3),
        });
        expect(await db.labels.updateLabel('nope', {name: 'x'})).toBe(false);
      });

      it('takes a deleted label off every fact and work item that has it', async () => {
        const {project, task} = await newTask();
        const dbLabel = await db.labels.createLabel({
          projectId: project.id,
          name: 'db',
        });
        const uiLabel = await db.labels.createLabel({
          projectId: project.id,
          name: 'ui',
        });
        await db.facts.upsertFact({
          projectId: project.id,
          key: 'folder.web',
          label: 'web/',
          value: 'x',
          labelIds: [dbLabel.id, uiLabel.id],
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: null,
          goalIds: [],
          labelIds: [uiLabel.id, dbLabel.id],
        });

        expect(await db.labels.deleteLabel(dbLabel.id)).toBe(true);

        expect(
          (await db.facts.getFactByKey(project.id, 'folder.web'))?.labelIds,
        ).toEqual([uiLabel.id]);
        expect((await db.workItems.getWorkItem(item.id))?.labelIds).toEqual([
          uiLabel.id,
        ]);
        expect(await db.labels.getLabel(dbLabel.id)).toBeNull();
        expect(await db.labels.deleteLabel(dbLabel.id)).toBe(false);
      });
    });

    describe('envs', () => {
      const files = [{path: '.env', text: 'DB_HOST=localhost\n'}];

      it('keeps an env with its files, renames and changes it, and stamps when', async () => {
        const app = await newProject('app');

        const env = await db.envs.createEnv({
          projectId: app.id,
          name: 'Local',
          files,
        });

        expect(env).toEqual({
          id: env.id,
          projectId: app.id,
          name: 'Local',
          files,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.envs.getEnv(env.id)).toEqual(env);
        clockAt(2);
        const more = [...files, {path: 'api/.env', text: 'PORT=1'}];
        expect(
          await db.envs.updateEnv(env.id, {name: 'Docker', files: more}),
        ).toBe(true);
        expect(await db.envs.getEnv(env.id)).toEqual({
          ...env,
          name: 'Docker',
          files: more,
          updatedAt: t(2),
        });
        expect(await db.envs.getEnv('nope')).toBeNull();
        expect(await db.envs.updateEnv('nope', {name: 'x'})).toBe(false);
      });

      it("lists a project's envs by name, ignoring case, and refuses the same name twice in one", async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        for (const [projectId, name] of [
          [app.id, 'Staging'],
          [app.id, 'local'],
          [other.id, 'local'],
        ] as const) {
          await db.envs.createEnv({projectId, name, files: []});
        }

        expect(
          (await db.envs.listEnvsByProject(app.id)).map(env => env.name),
        ).toEqual(['local', 'Staging']);
        await expect(
          db.envs.createEnv({projectId: app.id, name: 'local', files: []}),
        ).rejects.toBeInstanceOf(Error);
      });

      it('leaves a task that had a deleted env with none', async () => {
        const {project, task} = await newTask();
        const env = await db.envs.createEnv({
          projectId: project.id,
          name: 'Local',
          files,
        });
        await db.tasks.updateTask(task.id, {
          envId: env.id,
          envBy: {kind: 'agent', name: 'Build'},
        });
        expect(await db.tasks.getTask(task.id)).toMatchObject({
          envId: env.id,
          envBy: {kind: 'agent', name: 'Build'},
        });

        expect(await db.envs.deleteEnv(env.id)).toBe(true);

        expect((await db.tasks.getTask(task.id))?.envId).toBeNull();
        expect(await db.envs.deleteEnv(env.id)).toBe(false);
      });
    });

    describe('project files', () => {
      it("lists a project's files by path, one of each", async () => {
        const app = await newProject('app');
        const key = await db.projectFiles.createFile({
          projectId: app.id,
          path: 'config/key.json',
        });
        const cert = await db.projectFiles.createFile({
          projectId: app.id,
          path: 'certs/local.pem',
        });

        expect(key).toEqual({
          id: key.id,
          projectId: app.id,
          path: 'config/key.json',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.projectFiles.getFile(key.id)).toEqual(key);
        expect(await db.projectFiles.getFile('nope')).toBeNull();
        expect(await db.projectFiles.listFilesByProject(app.id)).toEqual([
          cert,
          key,
        ]);
        await expect(
          db.projectFiles.createFile({projectId: app.id, path: key.path}),
        ).rejects.toBeInstanceOf(Error);
      });

      it('keeps the bytes of each version, and lists them by name with their size', async () => {
        const app = await newProject('app');
        const file = await db.projectFiles.createFile({
          projectId: app.id,
          path: 'key.bin',
        });
        const bytes = new Uint8Array([0, 255, 10, 0, 7]);
        const test = await db.fileVersions.createVersion({
          fileId: file.id,
          name: 'Test',
          content: bytes,
        });
        const mine = await db.fileVersions.createVersion({
          fileId: file.id,
          name: 'mine',
          content: new Uint8Array(),
        });

        const found = await db.fileVersions.getVersion(test.id);
        expect(found).toMatchObject({fileId: file.id, name: 'Test'});
        expect([...(found?.content ?? [])]).toEqual([...bytes]);
        const info = (id: string, name: string, size: number) => ({
          id,
          fileId: file.id,
          name,
          size,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.fileVersions.listVersionsByFile(file.id)).toEqual([
          info(mine.id, 'mine', 0),
          info(test.id, 'Test', 5),
        ]);
        await expect(
          db.fileVersions.createVersion({
            fileId: file.id,
            name: 'Test',
            content: bytes,
          }),
        ).rejects.toBeInstanceOf(Error);
      });

      it('changes and deletes a version, and drops them all with their file', async () => {
        const app = await newProject('app');
        const file = await db.projectFiles.createFile({
          projectId: app.id,
          path: 'key.bin',
        });
        const make = (name: string) =>
          db.fileVersions.createVersion({
            fileId: file.id,
            name,
            content: new Uint8Array([1]),
          });
        const [one, two] = [await make('one'), await make('two')];
        clockAt(4);

        expect(
          await db.fileVersions.updateVersion(one.id, {
            content: new Uint8Array([1, 2]),
          }),
        ).toBe(true);
        expect(
          await db.fileVersions.updateVersion(one.id, {name: 'first'}),
        ).toBe(true);
        const changed = await db.fileVersions.getVersion(one.id);
        expect(changed).toMatchObject({name: 'first', updatedAt: t(4)});
        expect([...(changed?.content ?? [])]).toEqual([1, 2]);
        expect(await db.fileVersions.deleteVersion(two.id)).toBe(true);
        expect(await db.fileVersions.deleteVersion(two.id)).toBe(false);

        expect(await db.projectFiles.deleteFile(file.id)).toBe(true);
        expect(await db.fileVersions.getVersion(one.id)).toBeNull();
        expect(await db.projectFiles.deleteFile(file.id)).toBe(false);
      });
    });

    describe('counters', () => {
      it('counts up from 1 for each project on its own, and goes with its project', async () => {
        const app = await newProject('app');
        const other = await newProject('other');

        const counted = [
          await db.counters.nextCounter(app.id),
          await db.counters.nextCounter(app.id),
          await db.counters.nextCounter(other.id),
          await db.counters.nextCounter(app.id),
        ];

        expect(counted).toEqual([1, 2, 1, 3]);
        await db.projects.deleteProject(app.id);
        const again = await newProject('app');
        expect(await db.counters.nextCounter(again.id)).toBe(1);
      });

      it('never gives two at once the same number', async () => {
        const app = await newProject('app');

        const counted = await Promise.all(
          Array.from({length: 8}, () => db.counters.nextCounter(app.id)),
        );

        expect([...counted].sort((a, b) => a - b)).toEqual([
          1, 2, 3, 4, 5, 6, 7, 8,
        ]);
      });

      it('refuses a project that does not exist', async () => {
        await expect(db.counters.nextCounter('nope')).rejects.toBeInstanceOf(
          Error,
        );
      });
    });

    describe('workflows', () => {
      it('creates workflows, and lists them oldest first', async () => {
        const first = await db.workflows.createWorkflow({name: 'Default'});
        clockAt(1);
        const second = await db.workflows.createWorkflow({name: 'Bug fix'});

        expect(first).toEqual({
          id: first.id,
          name: 'Default',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.workflows.listWorkflows()).toEqual([first, second]);
        expect(await db.workflows.getWorkflow(first.id)).toEqual(first);
        expect(await db.workflows.getWorkflow('nope')).toBeNull();
      });

      it('lists saved workflows made in the same moment in the order they were made', async () => {
        const names = ['one', 'two', 'three', 'four', 'five', 'six'];
        for (const name of names) {
          await db.workflows.createWorkflow({name});
        }

        expect((await db.workflows.listWorkflows()).map(w => w.name)).toEqual(
          names,
        );
      });

      it('renames a workflow, and deletes it with its columns, agents, nodes and wires', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        const build = await db.workflowAgents.createAgent(
          agent(workflow.id, 'Build'),
        );
        const start = await db.workflowNodes.createNode(
          node(workflow.id, 'start'),
        );
        const send = await db.workflowNodes.createNode(
          node(workflow.id, 'send', {kind: 'action'}),
        );
        const wire = await db.wires.createWire({
          workflowId: workflow.id,
          fromNodeId: start.id,
          fromPort: 'out',
          toNodeId: send.id,
        });
        clockAt(2);

        expect(
          await db.workflows.updateWorkflow(workflow.id, {name: 'Feature'}),
        ).toBe(true);
        expect(await db.workflows.getWorkflow(workflow.id)).toMatchObject({
          name: 'Feature',
          updatedAt: t(2),
        });
        expect(await db.workflows.deleteWorkflow(workflow.id)).toBe(true);
        expect(await db.columns.getColumn(todo.id)).toBeNull();
        expect(await db.workflowAgents.getAgent(build.id)).toBeNull();
        expect(await db.workflowNodes.getNode(send.id)).toBeNull();
        expect(await db.wires.listWiresByWorkflow(workflow.id)).toEqual([]);
        expect(wire.workflowId).toBe(workflow.id);
        expect(await db.workflows.deleteWorkflow(workflow.id)).toBe(false);
        expect(await db.workflows.updateWorkflow('nope', {name: 'x'})).toBe(
          false,
        );
      });

      it("counts the projects on a workflow, and won't delete it while one is", async () => {
        const {project, board} = await newTask();
        const spare = await db.workflows.createWorkflow({name: 'Spare'});

        expect((await db.projects.getProject(project.id))?.workflowId).toBe(
          board.id,
        );
        expect(await db.workflows.countProjectsOn(board.id)).toBe(1);
        expect(await db.workflows.countProjectsOn(spare.id)).toBe(0);
        await expect(
          db.workflows.deleteWorkflow(board.id),
        ).rejects.toBeInstanceOf(Error);
        expect(await db.workflows.getWorkflow(board.id)).toEqual(board);
      });

      it('adds columns at the right end, and lists them left to right', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const other = await db.workflows.createWorkflow({name: 'Other'});

        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        await db.columns.createColumn(column(other.id, 'Elsewhere'));
        const building = await db.columns.createColumn(
          column(workflow.id, 'In progress', {
            category: 'started',
            color: 'amber',
          }),
        );

        expect(building).toEqual({
          id: building.id,
          workflowId: workflow.id,
          name: 'In progress',
          position: 2,
          category: 'started',
          color: 'amber',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.columns.listColumnsByWorkflow(workflow.id)).toEqual([
          todo,
          building,
        ]);
        expect(await db.columns.getColumn(building.id)).toEqual(building);
        expect(await db.columns.getColumn('nope')).toBeNull();
      });

      it('changes and deletes a column', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        const done = await db.columns.createColumn(column(workflow.id, 'Done'));
        clockAt(3);

        expect(
          await db.columns.updateColumn(todo.id, {
            name: 'Backlog',
            color: 'teal',
            category: 'started',
          }),
        ).toBe(true);
        expect(await db.columns.getColumn(todo.id)).toMatchObject({
          name: 'Backlog',
          color: 'teal',
          category: 'started',
          updatedAt: t(3),
        });
        expect(await db.columns.deleteColumn(done.id)).toBe(true);
        expect(await db.columns.getColumn(done.id)).toBeNull();
        expect(await db.columns.deleteColumn(done.id)).toBe(false);
        expect(await db.columns.updateColumn('nope', {name: 'x'})).toBe(false);
      });

      it('moves a column to another place, the others closing up around it', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const made = [];
        for (const name of ['Todo', 'Doing', 'Review', 'Done']) {
          made.push(await db.columns.createColumn(column(workflow.id, name)));
        }
        const names = async () =>
          (await db.columns.listColumnsByWorkflow(workflow.id)).map(c => [
            c.name,
            c.position,
          ]);
        clockAt(4);

        expect(await db.columns.moveColumn(made[3]!.id, 2)).toBe(true);
        expect(await names()).toEqual([
          ['Todo', 1],
          ['Done', 2],
          ['Doing', 3],
          ['Review', 4],
        ]);
        expect(await db.columns.getColumn(made[3]!.id)).toMatchObject({
          updatedAt: t(4),
        });
        // Past either end, it goes to that end.
        await db.columns.moveColumn(made[0]!.id, 9);
        await db.columns.moveColumn(made[2]!.id, 0);
        expect(await names()).toEqual([
          ['Review', 1],
          ['Done', 2],
          ['Doing', 3],
          ['Todo', 4],
        ]);
        expect(await db.columns.moveColumn('nope', 1)).toBe(false);
      });

      it("lists the tickets in a column, and won't delete it while one is", async () => {
        const {columns, task} = await newTask();
        const todo = columns[0]?.id as string;
        const done = columns[1]?.id as string;

        expect(await db.tasks.listTasksByColumn(todo)).toEqual([task]);
        expect(await db.tasks.listTasksByColumn(done)).toEqual([]);
        await expect(db.columns.deleteColumn(todo)).rejects.toBeInstanceOf(
          Error,
        );
        expect(await db.columns.getColumn(todo)).not.toBeNull();
        await db.tasks.updateTask(task.id, {columnId: done});
        expect(await db.columns.deleteColumn(todo)).toBe(true);
      });

      it('adds named agents at the end of the list, with their whole setup', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});

        const build = await db.workflowAgents.createAgent(
          agent(workflow.id, 'Build'),
        );
        clockAt(1);
        const reviewer = await db.workflowAgents.createAgent(
          agent(workflow.id, 'Reviewer', {
            mode: 'plan',
            model: 'sonnet',
            effort: 'low',
            instructions: 'You review.',
            autoCompact: 'off',
          }),
        );

        expect(reviewer).toEqual({
          id: reviewer.id,
          workflowId: workflow.id,
          name: 'Reviewer',
          position: 2,
          agent: 'claude-code',
          mode: 'plan',
          model: 'sonnet',
          effort: 'low',
          instructions: 'You review.',
          autoCompact: 'off',
          createdAt: t(1),
          updatedAt: t(1),
        });
        expect(
          await db.workflowAgents.listAgentsByWorkflow(workflow.id),
        ).toEqual([build, reviewer]);
        expect(await db.workflowAgents.getAgent('nope')).toBeNull();
      });

      it('changes and deletes a named agent', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const build = await db.workflowAgents.createAgent(
          agent(workflow.id, 'Build'),
        );
        clockAt(2);

        expect(
          await db.workflowAgents.updateAgent(build.id, {
            name: 'Builder',
            mode: null,
            instructions: 'You build.',
            autoCompact: 'auto',
          }),
        ).toBe(true);
        expect(await db.workflowAgents.getAgent(build.id)).toMatchObject({
          name: 'Builder',
          mode: null,
          instructions: 'You build.',
          autoCompact: 'auto',
          updatedAt: t(2),
        });
        expect(await db.workflowAgents.deleteAgent(build.id)).toBe(true);
        expect(await db.workflowAgents.getAgent(build.id)).toBeNull();
        expect(await db.workflowAgents.deleteAgent(build.id)).toBe(false);
        expect(await db.workflowAgents.updateAgent('nope', {name: 'x'})).toBe(
          false,
        );
      });

      it('adds, lists, moves and deletes nodes, a node taking its wires with it', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const moved = await db.workflowNodes.createNode(
          node(workflow.id, 'item_moved'),
        );
        clockAt(1);
        const gate = await db.workflowNodes.createNode(
          node(workflow.id, 'column_is', {
            kind: 'condition',
            config: {columnId: 'c1', which: 'to'},
            x: 240,
            y: 32,
          }),
        );
        await db.wires.createWire({
          workflowId: workflow.id,
          fromNodeId: moved.id,
          fromPort: 'out',
          toNodeId: gate.id,
        });
        clockAt(2);

        expect(gate).toEqual({
          id: gate.id,
          workflowId: workflow.id,
          kind: 'condition',
          type: 'column_is',
          config: {columnId: 'c1', which: 'to'},
          x: 240,
          y: 32,
          createdAt: t(1),
          updatedAt: t(1),
        });
        expect(await db.workflowNodes.listNodesByWorkflow(workflow.id)).toEqual(
          [moved, gate],
        );
        expect(
          await db.workflowNodes.updateNode(gate.id, {
            x: 300,
            config: {columnId: 'c2', which: 'in'},
          }),
        ).toBe(true);
        expect(await db.workflowNodes.getNode(gate.id)).toMatchObject({
          x: 300,
          y: 32,
          config: {columnId: 'c2', which: 'in'},
          updatedAt: t(2),
        });
        expect(await db.workflowNodes.deleteNode(gate.id)).toBe(true);
        expect(await db.wires.listWiresByWorkflow(workflow.id)).toEqual([]);
        expect(await db.workflowNodes.deleteNode(gate.id)).toBe(false);
        expect(await db.workflowNodes.updateNode('nope', {x: 1})).toBe(false);
      });

      it('adds wires in order, at most one between the same way out and node', async () => {
        const workflow = await db.workflows.createWorkflow({name: 'Default'});
        const gate = await db.workflowNodes.createNode(
          node(workflow.id, 'column_is', {kind: 'condition'}),
        );
        const send = await db.workflowNodes.createNode(
          node(workflow.id, 'send', {kind: 'action'}),
        );
        const move = await db.workflowNodes.createNode(
          node(workflow.id, 'move', {kind: 'action'}),
        );

        const yes = await db.wires.createWire({
          workflowId: workflow.id,
          fromNodeId: gate.id,
          fromPort: 'yes',
          toNodeId: send.id,
        });
        const no = await db.wires.createWire({
          workflowId: workflow.id,
          fromNodeId: gate.id,
          fromPort: 'no',
          toNodeId: send.id,
        });
        const also = await db.wires.createWire({
          workflowId: workflow.id,
          fromNodeId: gate.id,
          fromPort: 'yes',
          toNodeId: move.id,
        });

        expect(yes).toEqual({
          id: yes.id,
          workflowId: workflow.id,
          fromNodeId: gate.id,
          fromPort: 'yes',
          toNodeId: send.id,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.wires.listWiresByWorkflow(workflow.id)).toEqual([
          yes,
          no,
          also,
        ]);
        await expect(
          db.wires.createWire({
            workflowId: workflow.id,
            fromNodeId: gate.id,
            fromPort: 'yes',
            toNodeId: send.id,
          }),
        ).rejects.toBeInstanceOf(Error);
        expect(await db.wires.deleteWire(no.id)).toBe(true);
        expect(await db.wires.deleteWire(no.id)).toBe(false);
        expect(await db.wires.listWiresByWorkflow(workflow.id)).toEqual([
          yes,
          also,
        ]);
      });

      it('copies a workflow whole, every part pointing at the copied ones', async () => {
        const saved = await db.workflows.createWorkflow({name: 'Default'});
        const build = await db.workflowAgents.createAgent(
          agent(saved.id, 'Build', {instructions: 'You build.'}),
        );
        const todo = await db.columns.createColumn(column(saved.id, 'Todo'));
        const doing = await db.columns.createColumn(
          column(saved.id, 'Doing', {
            category: 'started',
            color: 'amber',
          }),
        );
        const review = await db.workflowAgents.createAgent(
          agent(saved.id, 'Reviewer', {autoCompact: 'off'}),
        );
        const moved = await db.workflowNodes.createNode(
          node(saved.id, 'item_moved', {x: 5}),
        );
        const into = await db.workflowNodes.createNode(
          node(saved.id, 'column_is', {
            kind: 'condition',
            config: {columnIds: [doing.id, todo.id], which: 'to'},
          }),
        );
        const send = await db.workflowNodes.createNode(
          node(saved.id, 'send', {
            kind: 'action',
            config: {agentId: build.id, text: 'Do {item.title}.'},
          }),
        );
        await db.workflowNodes.createNode(
          node(saved.id, 'move', {
            kind: 'action',
            config: {
              columnId: doing.id,
              target: 'next',
              fromColumnId: todo.id,
              number: null,
            },
          }),
        );
        await db.wires.createWire({
          workflowId: saved.id,
          fromNodeId: moved.id,
          fromPort: 'out',
          toNodeId: into.id,
        });
        await db.wires.createWire({
          workflowId: saved.id,
          fromNodeId: into.id,
          fromPort: doing.id,
          toNodeId: send.id,
        });
        await db.wires.createWire({
          workflowId: saved.id,
          fromNodeId: into.id,
          fromPort: 'other',
          toNodeId: send.id,
        });
        clockAt(6);

        const copy = await db.workflows.copyWorkflow(saved.id, {name: 'Mine'});

        const columns = await db.columns.listColumnsByWorkflow(copy.id);
        const agents = await db.workflowAgents.listAgentsByWorkflow(copy.id);
        const nodes = await db.workflowNodes.listNodesByWorkflow(copy.id);
        const links = await db.wires.listWiresByWorkflow(copy.id);
        expect(copy).toMatchObject({name: 'Mine'});
        expect(await db.workflows.getWorkflow(copy.id)).toEqual(copy);
        expect(
          columns.map(c => [c.name, c.position, c.category, c.color]),
        ).toEqual([
          ['Todo', 1, 'unstarted', 'gray'],
          ['Doing', 2, 'started', 'amber'],
        ]);
        expect(
          columns.every(c => c.createdAt.getTime() === t(6).getTime()),
        ).toBe(true);
        expect(columns.map(c => c.id)).not.toContain(todo.id);
        expect(
          agents.map(a => [a.name, a.instructions, a.autoCompact]),
        ).toEqual([
          ['Build', 'You build.', null],
          ['Reviewer', '', 'off'],
        ]);
        expect(agents.map(a => a.id)).not.toContain(review.id);
        expect(nodes.map(n => [n.type, n.x, n.config])).toEqual([
          ['item_moved', 5, {}],
          [
            'column_is',
            0,
            {columnIds: [columns[1]?.id, columns[0]?.id], which: 'to'},
          ],
          ['send', 0, {agentId: agents[0]?.id, text: 'Do {item.title}.'}],
          [
            'move',
            0,
            {
              columnId: columns[1]?.id,
              target: 'next',
              fromColumnId: columns[0]?.id,
              number: null,
            },
          ],
        ]);
        expect(links.map(w => [w.fromNodeId, w.fromPort, w.toNodeId])).toEqual([
          [nodes[0]?.id, 'out', nodes[1]?.id],
          // A switch's way out by a column is by the copy's own.
          [nodes[1]?.id, columns[1]?.id, nodes[2]?.id],
          [nodes[1]?.id, 'other', nodes[2]?.id],
        ]);
        expect(await db.columns.listColumnsByWorkflow(saved.id)).toHaveLength(
          2,
        );
      });

      it('seeds workflows only while there are none, even when asked at once', async () => {
        const shape: WorkflowShape = {
          columns: [
            {
              ref: 'todo',
              name: 'Todo',
              category: 'unstarted',
              color: 'gray',
            },
            {
              ref: 'done',
              name: 'Done',
              category: 'done',
              color: 'green',
            },
          ],
          agents: [
            {
              ref: 'build',
              name: 'Build',
              agent: 'claude-code',
              mode: 'auto',
              model: null,
              effort: null,
              instructions: '',
              autoCompact: null,
            },
          ],
          nodes: [
            {
              ref: 'start',
              kind: 'event',
              type: 'start',
              config: {columnId: 'todo', agentIds: ['build', 'gone']},
              x: 0,
              y: 0,
            },
            {
              ref: 'send',
              kind: 'action',
              type: 'send',
              config: {agentId: 'build', text: 'Go.'},
              x: 200,
              y: 0,
            },
          ],
          wires: [{from: 'start', port: 'out', to: 'send'}],
        };

        const seeds = [
          {name: 'Default', shape},
          {name: 'Second', shape},
        ];

        const [one, two] = await Promise.all([
          db.workflows.seedWorkflows(seeds),
          db.workflows.seedWorkflows(seeds),
        ]);
        const later = await db.workflows.seedWorkflows(seeds);

        const seeded = [...one, ...two];
        expect(seeded.map(w => w.name)).toEqual(['Default', 'Second']);
        expect(later).toEqual([]);
        expect(await db.workflows.listWorkflows()).toEqual(seeded);
        const id = seeded[0]?.id as string;
        const columns = await db.columns.listColumnsByWorkflow(id);
        const agents = await db.workflowAgents.listAgentsByWorkflow(id);
        const nodes = await db.workflowNodes.listNodesByWorkflow(id);
        expect(columns.map(c => [c.name, c.category])).toEqual([
          ['Todo', 'unstarted'],
          ['Done', 'done'],
        ]);
        expect(nodes.map(n => n.config)).toEqual([
          {columnId: columns[0]?.id, agentIds: [agents[0]?.id, 'gone']},
          {agentId: agents[0]?.id, text: 'Go.'},
        ]);
        expect(
          (await db.wires.listWiresByWorkflow(id)).map(w => [
            w.fromNodeId,
            w.toNodeId,
          ]),
        ).toEqual([[nodes[0]?.id, nodes[1]?.id]]);
      });
    });

    describe('test cases', () => {
      const newItem = async () => {
        const {task} = await newTask();
        return db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        });
      };

      it('numbers test cases per work item, untested, and finds them by number', async () => {
        const item = await newItem();

        const first = await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'Saving a used key',
          expected: 'It replaces the fact',
        });
        const second = await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'Saving a blank label',
          expected: 'It is refused',
        });

        expect(first).toEqual({
          id: first.id,
          workItemId: item.id,
          number: 1,
          text: 'Saving a used key',
          expected: 'It replaces the fact',
          status: 'untested',
          note: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(second.number).toBe(2);
        expect(await db.testCases.listTestCasesByWorkItem(item.id)).toEqual([
          first,
          second,
        ]);
        expect(await db.testCases.getTestCaseByNumber(item.id, 2)).toEqual(
          second,
        );
        expect(await db.testCases.getTestCaseByNumber(item.id, 3)).toBeNull();
      });

      it('saves a result, deletes one, and goes with its work item', async () => {
        const item = await newItem();
        const {id} = await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'x',
          expected: 'y',
        });
        clockAt(5);

        expect(
          await db.testCases.updateTestCase(id, {
            status: 'failed',
            note: 'It threw',
          }),
        ).toBe(true);
        expect(
          await db.testCases.getTestCaseByNumber(item.id, 1),
        ).toMatchObject({status: 'failed', note: 'It threw', updatedAt: t(5)});
        await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'z',
          expected: 'w',
        });
        expect(await db.testCases.deleteTestCase(id)).toBe(true);
        expect(await db.testCases.deleteTestCase(id)).toBe(false);
        await db.workItems.deleteWorkItem(item.id);
        expect(await db.testCases.listTestCasesByWorkItem(item.id)).toEqual([]);
      });
    });

    describe('tasks', () => {
      it('creates a task, numbered in its project, not cancelled, and finds it again', async () => {
        const app = await newProject('app');

        const task = await db.tasks.createTask({
          projectId: app.id,
          title: 'Sessions',
          overview: 'Talk to the agent',
          scope: [
            {
              number: 1,
              scope: 'api',
              module: 'auth/',
              changes: 'Adds sessions',
              impact: 'low',
              notes: '',
            },
          ],
          leftOut: 'No UI',
          type: 'feat',
          fromBranch: 'dev',
        });

        expect(task).toEqual({
          id: task.id,
          projectId: app.id,
          number: 1,
          title: 'Sessions',
          overview: 'Talk to the agent',
          scope: [
            {
              number: 1,
              scope: 'api',
              module: 'auth/',
              changes: 'Adds sessions',
              impact: 'low',
              notes: '',
            },
          ],
          leftOut: 'No UI',
          type: 'feat',
          fromBranch: 'dev',
          cancelledAt: null,
          worktreePath: null,
          archivedAt: null,
          cleaning: null,
          columnId: null,
          lastAgentId: null,
          sendCounts: {},
          heldSends: [],
          envId: null,
          envBy: null,
          filePicks: [],
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.tasks.getTask(task.id)).toEqual(task);
        expect(await db.tasks.getTaskByNumber(app.id, 1)).toEqual(task);
        expect(await db.tasks.getTaskByNumber(app.id, 2)).toBeNull();
        expect(await db.tasks.getTask('nope')).toBeNull();
      });

      it('numbers tasks per project, without repeats when added at once', async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        const task = (projectId: string, title: string) =>
          db.tasks.createTask({
            projectId,
            title,
            overview: '',
            scope: [],
            leftOut: '',
            type: 'fix',
          });

        await Promise.all(['a', 'b', 'c'].map(title => task(app.id, title)));
        const theirs = await task(other.id, 'x');

        expect(
          (await db.tasks.listTasksByProject(app.id)).map(x => x.number),
        ).toEqual([1, 2, 3]);
        expect(theirs.number).toBe(1);
        expect(await db.tasks.getTaskByNumber(other.id, 1)).toEqual(theirs);
        expect((await db.tasks.getTaskByNumber(app.id, 1))?.projectId).toBe(
          app.id,
        );
      });

      it("lists a project's tasks by number, even ones made in the same moment", async () => {
        const app = await newProject('app');
        const other = await newProject('other');
        const task = (projectId: string, title: string) =>
          db.tasks.createTask({
            projectId,
            title,
            overview: '',
            scope: [],
            leftOut: '',
            type: 'fix',
          });
        const titles = ['one', 'two', 'three', 'four', 'five', 'six'];
        for (const title of titles) await task(app.id, title);
        await task(other.id, 'elsewhere');

        expect(
          (await db.tasks.listTasksByProject(app.id)).map(x => [
            x.number,
            x.title,
          ]),
        ).toEqual(titles.map((title, at) => [at + 1, title]));
      });

      it('changes, cancels, restores and approves a task, and stamps when', async () => {
        const {task} = await newTask();
        clockAt(4);

        expect(
          await db.tasks.updateTask(task.id, {
            overview: 'Talk to any agent',
            type: 'refactor',
            cancelledAt: t(4),
          }),
        ).toBe(true);
        expect(await db.tasks.getTask(task.id)).toEqual({
          ...task,
          overview: 'Talk to any agent',
          type: 'refactor',
          cancelledAt: t(4),
          updatedAt: t(4),
        });
        const cleaning = {kind: 'archive' as const, error: 'In use.'};
        await db.tasks.updateTask(task.id, {cleaning});
        expect(await db.tasks.getTask(task.id)).toMatchObject({
          cleaning,
          archivedAt: null,
        });
        await db.tasks.updateTask(task.id, {cleaning: null, archivedAt: t(6)});
        expect(await db.tasks.getTask(task.id)).toMatchObject({
          cleaning: null,
          archivedAt: t(6),
        });

        await db.tasks.updateTask(task.id, {cancelledAt: null});
        expect((await db.tasks.getTask(task.id))?.cancelledAt).toBeNull();
        expect(await db.tasks.updateTask('nope', {title: 'x'})).toBe(false);
      });

      it('moves on its board, and keeps where its workflow is with it', async () => {
        const {columns, task, board} = await newTask();
        const build = await db.workflowAgents.createAgent(
          agent(board.id, 'Build'),
        );
        const changes = {
          columnId: columns[1]?.id as string,
          lastAgentId: build.id,
          sendCounts: {send: 2},
          heldSends: [
            {
              nodeId: 'send',
              agentId: 'build',
              text: 'Fix it.',
              why: 'failed' as const,
              message: 'no internet',
              at: 'now',
            },
            {
              nodeId: null,
              agentId: 'review',
              text: 'Look at it.',
              why: 'stopped' as const,
              at: 'now',
            },
          ],
        };
        clockAt(6);

        expect(task.columnId).toBe(columns[0]?.id);
        await db.tasks.updateTask(task.id, changes);
        expect(await db.tasks.getTask(task.id)).toEqual({
          ...task,
          ...changes,
          updatedAt: t(6),
        });
        await db.tasks.updateTask(task.id, {heldSends: []});
        expect((await db.tasks.getTask(task.id))?.heldSends).toEqual([]);
        await db.workflowAgents.deleteAgent(build.id);
        expect((await db.tasks.getTask(task.id))?.lastAgentId).toBeNull();
      });

      it('keeps its worktree until it is cleared', async () => {
        const {task} = await newTask();

        expect(task.worktreePath).toBeNull();
        await db.tasks.updateTask(task.id, {worktreePath: '/wt/TUK-1'});
        expect((await db.tasks.getTask(task.id))?.worktreePath).toBe(
          '/wt/TUK-1',
        );
        await db.tasks.updateTask(task.id, {worktreePath: null});
        expect((await db.tasks.getTask(task.id))?.worktreePath).toBeNull();
      });

      it('takes its questions, milestones, goals and work items with it when deleted', async () => {
        const {task} = await newTask();
        const question = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Which table?',
          options: [],
          multiple: false,
        });
        const milestone = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Backend',
          description: '',
        });
        const goal = await db.goals.createGoal({
          taskId: task.id,
          text: 'x',
          description: '',
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: milestone.id,
          goalIds: [goal.id],
          labelIds: [],
        });

        expect(await db.tasks.deleteTask(task.id)).toBe(true);

        expect(await db.tasks.getTask(task.id)).toBeNull();
        expect(await db.questions.getQuestion(question.id)).toBeNull();
        expect(await db.milestones.getMilestone(milestone.id)).toBeNull();
        expect(await db.goals.getGoal(goal.id)).toBeNull();
        expect(await db.workItems.getWorkItem(item.id)).toBeNull();
        expect(await db.tasks.deleteTask(task.id)).toBe(false);
      });

      it('keeps what each task needs first, in the order given, until it is changed or one is deleted', async () => {
        const {task: one, columns} = await newTask('One');
        const project = {id: one.projectId};
        const add = (title: string) =>
          db.tasks.createTask({
            projectId: project.id,
            title,
            overview: '',
            scope: [],
            leftOut: '',
            type: 'feat',
            fromBranch: 'dev',
            columnId: columns[0]?.id as string,
          });
        const [two, three] = [await add('Two'), await add('Three')];
        const {task: theirs} = await newTask('Theirs');
        const {task: also} = await newTask('Also');
        await db.tasks.setNeeds(theirs.id, [also.id]);
        await db.tasks.setNeeds(three.id, [two.id, one.id]);
        await db.tasks.setNeeds(two.id, [one.id]);

        expect(await db.tasks.listNeedsByProject(project.id)).toEqual([
          {taskId: two.id, needsId: one.id},
          {taskId: three.id, needsId: two.id},
          {taskId: three.id, needsId: one.id},
        ]);

        await db.tasks.setNeeds(three.id, [one.id, two.id]);
        await db.tasks.setNeeds(two.id, []);
        expect(await db.tasks.listNeedsByProject(project.id)).toEqual([
          {taskId: three.id, needsId: one.id},
          {taskId: three.id, needsId: two.id},
        ]);

        await db.tasks.deleteTask(one.id);
        expect(await db.tasks.listNeedsByProject(project.id)).toEqual([
          {taskId: three.id, needsId: two.id},
        ]);
      });
    });

    describe('questions', () => {
      it('numbers questions per task, keeps their options, and finds them by number', async () => {
        const {task} = await newTask('one');
        const {task: other} = await newTask('two');

        const first = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Which table?',
          options: [
            {label: 'Reuse it', description: 'No migration'},
            {label: 'A new one', description: null},
          ],
          multiple: false,
        });
        await db.questions.createQuestion({
          taskId: other.id,
          text: 'x',
          options: [],
          multiple: false,
        });
        const second = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Who answers?',
          options: [],
          multiple: false,
        });

        expect(first).toEqual({
          id: first.id,
          taskId: task.id,
          number: 1,
          text: 'Which table?',
          options: [
            {label: 'Reuse it', description: 'No migration'},
            {label: 'A new one', description: null},
          ],
          multiple: false,
          chosenOptions: [],
          customAnswer: null,
          answeredAt: null,
          skippedAt: null,
          toldAnswer: null,
          workItemId: null,
          sessionId: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(second.number).toBe(2);
        expect(await db.questions.listQuestionsByTask(task.id)).toEqual([
          first,
          second,
        ]);
        expect(await db.questions.getQuestionByNumber(task.id, 2)).toEqual(
          second,
        );
        expect(await db.questions.getQuestionByNumber(task.id, 3)).toBeNull();
        expect(await db.questions.getQuestion(first.id)).toEqual(first);
      });

      it('numbers questions added at once without repeats', async () => {
        const {task} = await newTask();

        await Promise.all(
          [1, 2, 3, 4].map(n =>
            db.questions.createQuestion({
              taskId: task.id,
              text: `q${n}`,
              options: [],
              multiple: false,
            }),
          ),
        );

        expect(
          (await db.questions.listQuestionsByTask(task.id)).map(q => q.number),
        ).toEqual([1, 2, 3, 4]);
      });

      it('saves an answer, and stamps when', async () => {
        const {task} = await newTask();
        const question = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Which table?',
          options: [{label: 'Reuse it', description: null}],
          multiple: false,
        });
        clockAt(9);

        expect(
          await db.questions.updateQuestion(question.id, {
            chosenOptions: [0, 1],
            customAnswer: 'with a view',
            answeredAt: t(9),
          }),
        ).toBe(true);
        expect(await db.questions.getQuestion(question.id)).toEqual({
          ...question,
          chosenOptions: [0, 1],
          customAnswer: 'with a view',
          answeredAt: t(9),
          updatedAt: t(9),
        });
        expect(await db.questions.updateQuestion('nope', {text: 'x'})).toBe(
          false,
        );
      });

      it("links a question to the work item and session that asked it, and lists a work item's by number", async () => {
        const {project, task} = await newTask();
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        });
        const asking = await db.sessions.createSession({
          projectId: project.id,
          agent: 'claude-code',
        });
        const asked = (text: string) =>
          db.questions.createQuestion({
            taskId: task.id,
            text,
            options: [],
            multiple: false,
            workItemId: item.id,
            sessionId: asking.id,
          });

        const first = await asked('Which table?');
        const plain = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Who answers?',
          options: [],
          multiple: false,
        });
        const third = await asked('Which index?');

        expect(first).toMatchObject({
          number: 1,
          workItemId: item.id,
          sessionId: asking.id,
        });
        expect(plain).toMatchObject({workItemId: null, sessionId: null});
        expect(await db.questions.getQuestion(first.id)).toEqual(first);
        expect(await db.questions.listQuestionsByWorkItem(item.id)).toEqual([
          first,
          third,
        ]);
        expect(await db.questions.listQuestionsByWorkItem('nope')).toEqual([]);
      });

      it('lists what a session asked, on any task, in the order it asked, with what it was told last', async () => {
        const {project, task} = await newTask();
        const other = await db.tasks.createTask({
          projectId: project.id,
          type: 'feat',
          title: 'Another',
          overview: '',
          scope: [],
          leftOut: '',
        });
        const asking = await db.sessions.createSession({
          projectId: project.id,
          agent: 'claude-code',
        });
        const ask = (taskId: string, text: string, sessionId?: string) =>
          db.questions.createQuestion({
            taskId,
            text,
            options: [],
            multiple: false,
            ...(sessionId !== undefined && {sessionId}),
          });
        clockAt(1);
        const first = await ask(other.id, 'Which table?', asking.id);
        clockAt(2);
        await ask(task.id, 'Who answers?');
        const second = await ask(task.id, 'Which index?', asking.id);
        const skipped = new Date();
        await db.questions.updateQuestion(first.id, {
          skippedAt: skipped,
          toldAnswer: '',
        });

        expect(first).toMatchObject({skippedAt: null, toldAnswer: null});
        expect(await db.questions.listQuestionsBySession(asking.id)).toEqual([
          {...first, skippedAt: skipped, toldAnswer: '', updatedAt: skipped},
          second,
        ]);
        expect(await db.questions.listQuestionsBySession('nope')).toEqual([]);
      });

      it('keeps a question, unlinked, when the session or work item that asked it goes', async () => {
        const {project, task} = await newTask();
        const itemNamed = (title: string) =>
          db.workItems.createWorkItem({
            taskId: task.id,
            title,
            description: '',
            milestoneId: null,
            goalIds: [],
            labelIds: [],
          });
        const linked = await itemNamed('Schema');
        const asking = await db.sessions.createSession({
          projectId: project.id,
          agent: 'claude-code',
        });
        const question = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Which table?',
          options: [],
          multiple: false,
          workItemId: linked.id,
          sessionId: asking.id,
        });

        await db.sessions.deleteSession(asking.id);
        expect(await db.questions.getQuestion(question.id)).toMatchObject({
          workItemId: linked.id,
          sessionId: null,
        });
        await db.workItems.deleteWorkItem(linked.id);
        expect(await db.questions.getQuestion(question.id)).toMatchObject({
          workItemId: null,
          sessionId: null,
        });
        expect(await db.questions.listQuestionsByWorkItem(linked.id)).toEqual(
          [],
        );
        expect(await db.questions.deleteQuestion(question.id)).toBe(true);
        expect(await db.questions.deleteQuestion(question.id)).toBe(false);
      });
    });

    describe('code comments', () => {
      const place = {
        from: {side: 'old' as const, line: 4},
        to: {side: 'new' as const, line: 6},
        numbers: {from: 5, to: 6},
        lines: ['-old', '+new', '+newer'],
      };

      it('numbers comments per task, keeps the lines they are about, changes them, and finds them by number', async () => {
        const {task} = await newTask('one');
        const {task: other} = await newTask('two');
        const add = (taskId: string, text: string) =>
          db.codeComments.createComment({
            taskId,
            workItemId: null,
            path: 'src/a.ts',
            place,
            text,
          });

        const first = await add(task.id, 'Why?');
        const second = await add(task.id, 'Rename it.');
        const theirs = await add(other.id, 'Theirs.');
        clockAt(2);
        await db.codeComments.updateComment(first.id, {
          askedAt: t(1),
          doneAt: t(2),
          outcome: 'It was slow.',
        });

        expect(first).toEqual({
          id: first.id,
          taskId: task.id,
          number: 1,
          workItemId: null,
          path: 'src/a.ts',
          place,
          text: 'Why?',
          askedAt: null,
          doneAt: null,
          outcome: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        const changed = {
          ...first,
          askedAt: t(1),
          doneAt: t(2),
          outcome: 'It was slow.',
          updatedAt: t(2),
        };
        expect(await db.codeComments.listCommentsByTask(task.id)).toEqual([
          changed,
          second,
        ]);
        expect(second.number).toBe(2);
        expect(theirs.number).toBe(1);
        expect(await db.codeComments.getCommentByNumber(task.id, 1)).toEqual(
          changed,
        );
        expect(await db.codeComments.getCommentByNumber(task.id, 3)).toBeNull();
        expect(await db.codeComments.updateComment('nope', {text: 'x'})).toBe(
          false,
        );
      });

      it('goes when deleted, and with its task, but stays with none when its work item goes', async () => {
        const {task} = await newTask();
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        });
        const add = (text: string) =>
          db.codeComments.createComment({
            taskId: task.id,
            workItemId: item.id,
            path: 'src/a.ts',
            place,
            text,
          });
        const first = await add('One');
        await add('Two');

        expect(await db.codeComments.deleteComment(first.id)).toBe(true);
        expect(await db.codeComments.deleteComment(first.id)).toBe(false);
        await db.workItems.deleteWorkItem(item.id);
        expect(
          (await db.codeComments.listCommentsByTask(task.id)).map(c => [
            c.text,
            c.workItemId,
          ]),
        ).toEqual([['Two', null]]);
        await db.tasks.deleteTask(task.id);
        expect(await db.codeComments.listCommentsByTask(task.id)).toEqual([]);
      });
    });

    describe('milestones', () => {
      it('numbers milestones per task, keeps their descriptions, changes them, and finds them by number', async () => {
        const {task} = await newTask();

        const first = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Backend',
          description: 'The tables and the service over them',
        });
        const second = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'UI',
          description: '',
        });
        clockAt(2);
        await db.milestones.updateMilestone(first.id, {title: 'Server'});
        await db.milestones.updateMilestone(second.id, {
          description: 'Screens',
        });

        expect(first).toEqual({
          id: first.id,
          taskId: task.id,
          number: 1,
          title: 'Backend',
          description: 'The tables and the service over them',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.milestones.listMilestonesByTask(task.id)).toEqual([
          {...first, title: 'Server', updatedAt: t(2)},
          {...second, description: 'Screens', updatedAt: t(2)},
        ]);
        expect(await db.milestones.getMilestoneByNumber(task.id, 2)).toEqual({
          ...second,
          description: 'Screens',
          updatedAt: t(2),
        });
        expect(await db.milestones.getMilestoneByNumber(task.id, 3)).toBeNull();
        expect(await db.milestones.updateMilestone('nope', {title: 'x'})).toBe(
          false,
        );
      });

      it('leaves its work items in no milestone when deleted', async () => {
        const {task} = await newTask();
        const milestone = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Backend',
          description: '',
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: milestone.id,
          goalIds: [],
          labelIds: [],
        });

        expect(await db.milestones.deleteMilestone(milestone.id)).toBe(true);

        expect((await db.workItems.getWorkItem(item.id))?.milestoneId).toBe(
          null,
        );
        expect(await db.milestones.deleteMilestone(milestone.id)).toBe(false);
      });
    });

    describe('goals', () => {
      it('numbers goals per task, keeps their descriptions, changes them, and finds them by number', async () => {
        const {task} = await newTask();

        const first = await db.goals.createGoal({
          taskId: task.id,
          text: 'Talk to the agent',
          description: 'Over ACP, as a session that resumes',
        });
        const second = await db.goals.createGoal({
          taskId: task.id,
          text: 'Keep it across restarts',
          description: '',
        });
        clockAt(2);
        await db.goals.updateGoal(second.id, {text: 'Resume after restarts'});
        await db.goals.updateGoal(first.id, {description: 'Over ACP'});

        expect(first).toEqual({
          id: first.id,
          taskId: task.id,
          number: 1,
          text: 'Talk to the agent',
          description: 'Over ACP, as a session that resumes',
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.goals.listGoalsByTask(task.id)).toEqual([
          {...first, description: 'Over ACP', updatedAt: t(2)},
          {...second, text: 'Resume after restarts', updatedAt: t(2)},
        ]);
        expect(await db.goals.getGoalByNumber(task.id, 2)).toEqual({
          ...second,
          text: 'Resume after restarts',
          updatedAt: t(2),
        });
        expect(await db.goals.getGoalByNumber(task.id, 3)).toBeNull();
        expect(await db.goals.updateGoal('nope', {text: 'x'})).toBe(false);
      });

      it('takes a deleted goal off the work items that served it', async () => {
        const {task} = await newTask();
        const goal = await db.goals.createGoal({
          taskId: task.id,
          text: 'x',
          description: '',
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          milestoneId: null,
          goalIds: [goal.id],
          labelIds: [],
        });

        expect(await db.goals.deleteGoal(goal.id)).toBe(true);

        expect((await db.workItems.getWorkItem(item.id))?.goalIds).toEqual([]);
        expect(await db.goals.deleteGoal(goal.id)).toBe(false);
      });
    });

    describe('work items', () => {
      /** A task with a goal, a question, a milestone and two labels to link to. */
      const planned = async () => {
        const {project, task} = await newTask();
        const goals = [
          await db.goals.createGoal({
            taskId: task.id,
            text: 'one',
            description: '',
          }),
          await db.goals.createGoal({
            taskId: task.id,
            text: 'two',
            description: '',
          }),
        ];
        const milestone = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Backend',
          description: '',
        });
        const labels = [
          await db.labels.createLabel({projectId: project.id, name: 'db'}),
          await db.labels.createLabel({projectId: project.id, name: 'ui'}),
        ];
        const item = (title: string) => ({
          taskId: task.id,
          title,
          description: `${title} it`,
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        });
        return {task, goals, milestone, labels, item};
      };

      it('numbers work items per task, with their links in the order given', async () => {
        const {task, goals, milestone, labels, item} = await planned();

        const first = await db.workItems.createWorkItem({
          ...item('Schema'),
          milestoneId: milestone.id,
          goalIds: [goals[1]?.id as string, goals[0]?.id as string],
          labelIds: [labels[1]?.id as string, labels[0]?.id as string],
        });
        const second = await db.workItems.createWorkItem(item('Service'));

        const expected = {
          id: first.id,
          taskId: task.id,
          number: 1,
          title: 'Schema',
          description: 'Schema it',
          status: 'todo',
          request: null,
          milestoneId: milestone.id,
          goalIds: [goals[1]?.id, goals[0]?.id],
          labelIds: [labels[1]?.id, labels[0]?.id],
          outcome: null,
          createdAt: t(0),
          updatedAt: t(0),
        };
        expect(first).toEqual(expected);
        expect(await db.workItems.getWorkItem(first.id)).toEqual(expected);
        expect(second.number).toBe(2);
        expect(await db.workItems.listWorkItemsByTask(task.id)).toEqual([
          expected,
          second,
        ]);
        expect(await db.workItems.getWorkItemByNumber(task.id, 2)).toEqual(
          second,
        );
        expect(await db.workItems.getWorkItemByNumber(task.id, 3)).toBeNull();
        expect(await db.workItems.getWorkItem('nope')).toBeNull();
      });

      it("lists the labels a project's tasks have on any work item, each once a task", async () => {
        const {task, labels, item} = await planned();
        const [one, two] = labels.map(label => label.id) as [string, string];
        await db.workItems.createWorkItem({...item('A'), labelIds: [one, two]});
        await db.workItems.createWorkItem({...item('B'), labelIds: [one]});

        const found = await db.workItems.listTaskLabelsByProject(
          task.projectId,
        );
        expect(found).toHaveLength(2);
        expect(found).toEqual(
          expect.arrayContaining([
            {taskId: task.id, labelId: one},
            {taskId: task.id, labelId: two},
          ]),
        );
        expect(await db.workItems.listTaskLabelsByProject('nope')).toEqual([]);
      });

      it('changes a work item, replacing only the links given', async () => {
        const {goals, labels, item} = await planned();
        const created = await db.workItems.createWorkItem({
          ...item('Schema'),
          goalIds: [goals[0]?.id as string],
          labelIds: [labels[0]?.id as string],
        });
        clockAt(6);

        expect(
          await db.workItems.updateWorkItem(created.id, {
            status: 'done',
            request: 'Name them in the plural.',
            outcome: 'Added the tables.',
            goalIds: [goals[1]?.id as string, goals[0]?.id as string],
            labelIds: [],
          }),
        ).toBe(true);

        expect(await db.workItems.getWorkItem(created.id)).toEqual({
          ...created,
          status: 'done',
          request: 'Name them in the plural.',
          outcome: 'Added the tables.',
          goalIds: [goals[1]?.id, goals[0]?.id],
          labelIds: [],
          updatedAt: t(6),
        });
        expect(await db.workItems.updateWorkItem('nope', {title: 'x'})).toBe(
          false,
        );
      });

      it('writes each work item whole: a bad link saves none of it', async () => {
        const {task, item} = await planned();

        await expect(
          db.workItems.createWorkItem({...item('Schema'), goalIds: ['nope']}),
        ).rejects.toBeInstanceOf(Error);

        expect(await db.workItems.listWorkItemsByTask(task.id)).toEqual([]);
      });

      it('changes a work item whole: a bad link changes none of it', async () => {
        const {goals, item} = await planned();
        const created = await db.workItems.createWorkItem({
          ...item('Schema'),
          goalIds: [goals[0]?.id as string],
        });

        await expect(
          db.workItems.updateWorkItem(created.id, {
            title: 'Tables',
            goalIds: ['nope'],
          }),
        ).rejects.toBeInstanceOf(Error);

        expect(await db.workItems.getWorkItem(created.id)).toEqual(created);
      });

      it('numbers work items added at once without repeats', async () => {
        const {task, item} = await planned();

        await Promise.all(
          ['a', 'b', 'c', 'd'].map(title =>
            db.workItems.createWorkItem(item(title)),
          ),
        );

        expect(
          (await db.workItems.listWorkItemsByTask(task.id)).map(w => w.number),
        ).toEqual([1, 2, 3, 4]);
      });

      it('deletes a work item, and keeps what it linked to', async () => {
        const {task, goals, labels, item} = await planned();
        const {id} = await db.workItems.createWorkItem({
          ...item('Schema'),
          goalIds: [goals[0]?.id as string],
          labelIds: [labels[0]?.id as string],
        });

        expect(await db.workItems.deleteWorkItem(id)).toBe(true);

        expect(await db.workItems.listWorkItemsByTask(task.id)).toEqual([]);
        expect(await db.goals.listGoalsByTask(task.id)).toHaveLength(2);
        expect(await db.workItems.deleteWorkItem(id)).toBe(false);
      });
    });

    describe("coding agents' defaults", () => {
      it('keeps each coding agent its defaults, setting only what is given, and lists them by agent', async () => {
        expect(await db.codingAgents.getDefaults('claude-code')).toBeNull();
        expect(await db.codingAgents.listDefaults()).toEqual([]);

        await db.codingAgents.setDefaults('claude-code', {
          mode: 'auto',
          model: 'opus',
        });
        clockAt(1);
        await db.codingAgents.setDefaults('claude-code', {effort: 'high'});
        await db.codingAgents.setDefaults('antigravity', {
          model: 'gemini-4-neon',
          autoCompact: 400_000,
          signedOut: true,
        });
        clockAt(2);
        await db.codingAgents.setDefaults('antigravity', {model: null});

        expect(await db.codingAgents.getDefaults('claude-code')).toEqual({
          agent: 'claude-code',
          mode: 'auto',
          model: 'opus',
          effort: 'high',
          autoCompact: null,
          signedOut: false,
          updatedAt: t(1),
        });
        expect(await db.codingAgents.listDefaults()).toEqual([
          {
            agent: 'antigravity',
            mode: null,
            model: null,
            effort: null,
            autoCompact: 400_000,
            signedOut: true,
            updatedAt: t(2),
          },
          await db.codingAgents.getDefaults('claude-code'),
        ]);
      });
    });

    describe('app settings', () => {
      it('has none set at first, then keeps each as set, setting only what is given', async () => {
        expect(await db.appSettings.getSettings()).toEqual({
          theme: null,
          textSize: null,
          codeFont: null,
          diffFont: null,
          reduceMotion: null,
          worktreeRoot: null,
        });

        await db.appSettings.setSettings({theme: 'wove', reduceMotion: false});
        await db.appSettings.setSettings({
          textSize: 'large',
          codeFont: {family: 'JetBrains Mono', size: 12, weight: 'regular'},
          diffFont: {family: 'Iosevka', size: 16, weight: 'bold'},
          worktreeRoot: 'D:\\worktrees',
        });
        await db.appSettings.setSettings({theme: 'dark'});

        expect(await db.appSettings.getSettings()).toEqual({
          theme: 'dark',
          textSize: 'large',
          codeFont: {family: 'JetBrains Mono', size: 12, weight: 'regular'},
          diffFont: {family: 'Iosevka', size: 16, weight: 'bold'},
          reduceMotion: false,
          worktreeRoot: 'D:\\worktrees',
        });

        await db.appSettings.setSettings({
          diffFont: null,
          worktreeRoot: null,
        });
        expect(await db.appSettings.getSettings()).toEqual({
          theme: 'dark',
          textSize: 'large',
          codeFont: {family: 'JetBrains Mono', size: 12, weight: 'regular'},
          diffFont: null,
          reduceMotion: false,
          worktreeRoot: null,
        });
      });
    });

    describe('sessions', () => {
      it("creates a project's session, stamped now, and finds it again", async () => {
        const app = await newProject('app');

        const session = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });

        expect(session).toEqual({
          id: session.id,
          projectId: app.id,
          taskId: null,
          story: false,
          agentId: null,
          agent: 'claude-code',
          agentSessionId: null,
          clearedAt: null,
          told: null,
          mode: null,
          model: null,
          effort: null,
          autoCompact: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        clockAt(1);
        const second = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        expect(await db.sessions.getSession(session.id)).toEqual(session);
        expect(await db.sessions.listSessionsByProject(app.id)).toEqual([
          session,
          second,
        ]);
        expect(await db.sessions.getSession('nope')).toBeNull();
        expect(
          await db.sessions.listSessionsByProject(
            (await newProject('other')).id,
          ),
        ).toEqual([]);
      });

      it('keeps a chat with no project, listed apart from every project’s', async () => {
        const app = await newProject('app');
        const own = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        clockAt(1);
        const home = await db.sessions.createSession({
          projectId: null,
          agent: 'claude-code',
        });

        expect(home.projectId).toBeNull();
        expect(await db.sessions.getSession(home.id)).toEqual(home);
        expect(await db.sessions.listSessionsByProject(null)).toEqual([home]);
        expect(await db.sessions.listSessionsByProject(app.id)).toEqual([own]);
      });

      it("keeps a chat's own coding agent, mode, model, effort and auto-compact, and changes them", async () => {
        const app = await newProject('app');
        const chat = await db.sessions.createSession({
          projectId: app.id,
          agent: 'antigravity',
          mode: 'plan',
          model: 'gemini-4-neon',
        });
        clockAt(3);

        expect(chat).toMatchObject({
          agent: 'antigravity',
          mode: 'plan',
          model: 'gemini-4-neon',
          effort: null,
          autoCompact: null,
        });
        expect(
          await db.sessions.updateSession(chat.id, {
            agent: 'claude-code',
            mode: null,
            effort: 'high',
            autoCompact: 'off',
          }),
        ).toBe(true);
        expect(await db.sessions.getSession(chat.id)).toMatchObject({
          agent: 'claude-code',
          mode: null,
          model: 'gemini-4-neon',
          effort: 'high',
          autoCompact: 'off',
          updatedAt: t(3),
        });
      });

      it("finds a named agent's session for a task, apart from its other tasks'", async () => {
        const {project, columns, task, board} = await newTask();
        const build = await db.workflowAgents.createAgent(
          agent(board.id, 'Build'),
        );
        const second = await db.tasks.createTask({
          projectId: project.id,
          title: 'Second',
          overview: '',
          scope: [],
          leftOut: '',
          type: 'fix',
          columnId: columns[0]?.id as string,
        });
        const sessionOf = (taskId: string) =>
          db.sessions.createSession({
            projectId: project.id,
            taskId,
            agentId: build.id,
            agent: 'claude-code',
          });

        expect(await db.sessions.findAgentSession(build.id, task.id)).toBe(
          null,
        );
        const own = await sessionOf(task.id);
        const others = await sessionOf(second.id);

        expect(own).toMatchObject({
          taskId: task.id,
          agentId: build.id,
          story: false,
        });
        expect(await db.sessions.findAgentSession(build.id, task.id)).toEqual(
          own,
        );
        expect(await db.sessions.findAgentSession(build.id, second.id)).toEqual(
          others,
        );
        expect(await db.sessions.listSessionsByProject(project.id)).toEqual([]);

        // What it was told is kept with it.
        expect(own.told).toBeNull();
        const told = {'task.overview': 'Overview: Ship it'};
        await db.sessions.updateSession(own.id, {told});
        expect((await db.sessions.getSession(own.id))?.told).toEqual(told);

        // A cleared one is no longer the agent's: a new one is, and the
        // cleared one stays, with when it was cleared.
        clockAt(2);
        expect(await db.sessions.updateSession(own.id, {clearedAt: t(2)})).toBe(
          true,
        );
        expect(await db.sessions.findAgentSession(build.id, task.id)).toBe(
          null,
        );
        const fresh = await sessionOf(task.id);
        expect(fresh.clearedAt).toBeNull();
        expect(await db.sessions.findAgentSession(build.id, task.id)).toEqual(
          fresh,
        );
        expect(
          (await db.sessions.listSessionsByTask(task.id)).map(s => [
            s.id,
            s.clearedAt,
          ]),
        ).toEqual([
          [own.id, t(2)],
          [fresh.id, null],
        ]);
        await db.workflowAgents.deleteAgent(build.id);
        expect((await db.sessions.getSession(own.id))?.agentId).toBeNull();
        await db.tasks.deleteTask(second.id);
        expect(await db.sessions.getSession(others.id)).toBeNull();
      });

      it("keeps a task's sessions, its story among them, apart from the project's, in the order they were made", async () => {
        const {project, task} = await newTask();
        const story = await db.sessions.createSession({
          projectId: project.id,
          taskId: task.id,
          story: true,
          agent: 'claude-code',
        });
        const made = [story];
        for (let n = 0; n < 5; n += 1) {
          made.push(
            await db.sessions.createSession({
              projectId: project.id,
              taskId: task.id,
              agent: 'claude-code',
            }),
          );
        }
        const chat = await db.sessions.createSession({
          projectId: project.id,
          agent: 'claude-code',
        });

        expect(story).toMatchObject({story: true, agentId: null});
        expect(await db.sessions.listSessionsByTask(task.id)).toEqual(made);
        expect(await db.sessions.listSessionsByProject(project.id)).toEqual([
          chat,
        ]);
      });

      it("keeps the agent's own id once it has one, and stamps when", async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        clockAt(8);

        expect(
          await db.sessions.updateSession(id, {agentSessionId: 'acp-1'}),
        ).toBe(true);
        expect(await db.sessions.getSession(id)).toMatchObject({
          agentSessionId: 'acp-1',
          createdAt: t(0),
          updatedAt: t(8),
        });
        expect(
          await db.sessions.updateSession('nope', {agentSessionId: 'x'}),
        ).toBe(false);
      });

      it('logs events in order, numbered per session, at the time they happened', async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });

        const prompt = await db.sessionEvents.createEvent({
          sessionId: one.id,
          createdAt: t(3),
          type: 'prompt',
          data: {text: 'Add a rule'},
        });
        await db.sessionEvents.createEvent({
          sessionId: two.id,
          createdAt: t(3),
          type: 'prompt',
          data: {text: 'x'},
        });
        const reply = await db.sessionEvents.createEvent({
          sessionId: one.id,
          createdAt: t(4),
          type: 'message',
          data: {text: 'Done.', messageId: null},
        });

        expect(prompt).toEqual({
          id: prompt.id,
          sessionId: one.id,
          seq: 1,
          createdAt: t(3),
          type: 'prompt',
          data: {text: 'Add a rule'},
          workItemId: null,
        });
        expect(await db.sessionEvents.listEventsBySession(one.id)).toEqual([
          prompt,
          reply,
        ]);
        expect(reply.seq).toBe(2);
      });

      it("lists a work item's events, and a task's, from every session, in the order they happened", async () => {
        const {project, task} = await newTask();
        const make = (title: string) =>
          db.workItems.createWorkItem({
            taskId: task.id,
            title,
            description: '',
            milestoneId: null,
            goalIds: [],
            labelIds: [],
          });
        const item = await make('Schema');
        const other = await make('API');
        const build = await db.sessions.createSession({
          projectId: project.id,
          taskId: task.id,
          agent: 'claude-code',
        });
        const shared = await db.sessions.createSession({
          projectId: project.id,
          taskId: task.id,
          agent: 'claude-code',
        });
        const add = (
          sessionId: string,
          minute: number,
          workItemId: string | null,
        ) =>
          db.sessionEvents.createEvent({
            sessionId,
            createdAt: t(minute),
            type: 'message',
            data: {minute},
            workItemId,
          });
        const chat = await db.sessions.createSession({
          projectId: project.id,
          agent: 'claude-code',
        });
        const second = await add(shared.id, 4, item.id);
        const others = await add(shared.id, 5, other.id);
        const first = await add(build.id, 2, item.id);
        const none = await add(shared.id, 6, null);
        const third = await add(build.id, 7, item.id);
        await add(chat.id, 3, null);

        expect(await db.sessionEvents.listEventsByWorkItem(item.id)).toEqual([
          first,
          second,
          third,
        ]);
        expect(await db.sessionEvents.listEventsByTask(task.id)).toEqual([
          first,
          second,
          others,
          none,
          third,
        ]);
        await db.workItems.deleteWorkItem(other.id);
        expect(
          (await db.sessionEvents.listEventsBySession(shared.id)).map(
            e => e.workItemId,
          ),
        ).toEqual([item.id, null, null]);
      });

      it('numbers events added at once without gaps or repeats', async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });

        await Promise.all(
          Array.from({length: 10}, (_, n) =>
            db.sessionEvents.createEvent({
              sessionId: id,
              createdAt: t(n),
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
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        for (const sessionId of [one.id, two.id, one.id, one.id, two.id]) {
          await db.sessionEvents.createEvent({
            sessionId,
            createdAt: t(3),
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

      it("finds a session's latest event of the types asked, by its place in the log", async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        const add = (sessionId: string, type: string, minute: number) =>
          db.sessionEvents.createEvent({
            sessionId,
            createdAt: t(minute),
            type,
            data: {minute},
          });
        await add(one.id, 'move_refused', 5);
        const moved = await add(one.id, 'moved', 6);
        await add(one.id, 'message', 7);
        // Logged later, though it says it happened earlier.
        const failed = await add(one.id, 'action_failed', 1);
        await add(one.id, 'stop', 8);
        await add(two.id, 'moved', 9);

        expect(
          await db.sessionEvents.getLatestEvent(one.id, [
            'move_refused',
            'action_failed',
            'moved',
          ]),
        ).toEqual(failed);
        expect(
          await db.sessionEvents.getLatestEvent(one.id, ['moved', 'nope']),
        ).toEqual(moved);
        expect(
          await db.sessionEvents.getLatestEvent(one.id, ['finished']),
        ).toBeNull();
        expect(await db.sessionEvents.getLatestEvent(one.id, [])).toBeNull();
        expect(
          await db.sessionEvents.getLatestEvent('nope', ['moved']),
        ).toBeNull();
      });

      it("finds a session's first event of a few types, by its place in the log", async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        const add = (type: string, minute: number) =>
          db.sessionEvents.createEvent({
            sessionId: one.id,
            createdAt: t(minute),
            type,
            data: {minute},
          });
        await add('message', 4);
        const first = await add('prompt', 5);
        await add('prompt', 1);

        expect(
          await db.sessionEvents.getFirstEvent(one.id, ['prompt', 'nope']),
        ).toEqual(first);
        expect(
          await db.sessionEvents.getFirstEvent(one.id, ['stop']),
        ).toBeNull();
        expect(await db.sessionEvents.getFirstEvent(one.id, [])).toBeNull();
        expect(
          await db.sessionEvents.getFirstEvent('nope', ['prompt']),
        ).toBeNull();
      });

      it('deletes a session with its log, leaving the others', async () => {
        const app = await newProject('app');
        const one = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        for (const sessionId of [one.id, two.id]) {
          await db.sessionEvents.createEvent({
            sessionId,
            createdAt: t(1),
            type: 'prompt',
            data: {text: 'hello'},
          });
        }

        expect(await db.sessions.deleteSession(one.id)).toBe(true);

        expect(await db.sessions.getSession(one.id)).toBeNull();
        expect(await db.sessionEvents.listEventsBySession(one.id)).toEqual([]);
        expect(await db.sessions.listSessionsByProject(app.id)).toEqual([two]);
        expect(await db.sessionEvents.listEventsBySession(two.id)).toHaveLength(
          1,
        );
        expect(await db.sessions.deleteSession(one.id)).toBe(false);
      });

      it('goes with its project, events and all', async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          agent: 'claude-code',
        });
        await db.sessionEvents.createEvent({
          sessionId: id,
          createdAt: t(2),
          type: 'prompt',
          data: {},
        });

        await db.projects.deleteProject(app.id);

        expect(await db.sessions.getSession(id)).toBeNull();
        expect(await db.sessionEvents.listEventsBySession(id)).toEqual([]);
      });
    });

    describe('search', () => {
      let repos = 0;
      beforeEach(() => {
        repos = 0;
      });
      /** A task of that title, in a project called nothing like it. */
      const taskOf = (title: string) => {
        repos += 1;
        return newTask(title, `repo${repos}`);
      };

      const search = (words: string, projectId: string | null = null) =>
        db.search.search(words, {projectId, each: 20});

      /** What was found, as what it is and what it is called or says. */
      const found = async (words: string, projectId?: string) =>
        (await search(words, projectId)).map(
          ({kind, title, passage}) => `${kind}: ${title || passage}`,
        );

      const newItem = (taskId: string, title: string, description = '') =>
        db.workItems.createWorkItem({
          taskId,
          title,
          description,
          milestoneId: null,
          goalIds: [],
          labelIds: [],
        });

      const newSession = (projectId: string | null, taskId?: string) =>
        db.sessions.createSession({
          projectId,
          agent: 'claude-code',
          ...(taskId !== undefined && {taskId}),
        });

      const say = (
        sessionId: string,
        type: string,
        data: Record<string, unknown>,
      ) =>
        db.sessionEvents.createEvent({sessionId, createdAt: t(5), type, data});

      it('finds a task by the start of the words of its title, and where it stands', async () => {
        const {project, task} = await taskOf('Sign in with Google');

        expect(await search('goo SIGN')).toEqual([
          {
            kind: 'task',
            id: task.id,
            title: 'Sign in with Google',
            passage: null,
            project: {id: project.id, key: project.key, name: project.name},
            task: {
              id: task.id,
              number: 1,
              title: 'Sign in with Google',
              column: {name: 'Todo', color: 'gray'},
            },
            number: null,
            workItemNumber: null,
            status: null,
            workflow: null,
            sessionId: null,
            agent: null,
            at: null,
          },
        ]);
        // Not from inside a word, and every word must be there.
        expect(await found('oogle')).toEqual([]);
        expect(await found('google outlook')).toEqual([]);
        expect(await found('')).toEqual([]);
        expect(await found('"-*')).toEqual([]);
      });

      it('finds words whatever their accents, and code by its parts', async () => {
        const {task} = await taskOf('Café menu');
        await newItem(task.id, 'Move auth/session.ts');

        expect(await found('cafe')).toEqual(['task: Café menu']);
        expect(await found('session.ts')).toEqual([
          'work_item: Move auth/session.ts',
        ]);
      });

      it('gives the words around what is found past the title', async () => {
        const {task} = await taskOf('Sessions');
        await db.tasks.updateTask(task.id, {
          overview: 'People stay in.\nTheir cookie is renewed every day.',
        });

        expect(
          (await search('cookie')).map(({title, passage}) => [title, passage]),
        ).toEqual([
          [
            'Sessions',
            expect.stringContaining('Their cookie is renewed every day.'),
          ],
        ]);
        // Its scope and what it leaves out are its too.
        expect(await found('auth adds')).toEqual(['task: Sessions']);
        expect(await found('no ui')).toEqual(['task: Sessions']);
      });

      it('finds what is in a task, by its number there and how it stands', async () => {
        const {project, task} = await taskOf('Billing');
        await db.questions.createQuestion({
          taskId: task.id,
          text: 'Which zebra?',
          options: [{label: 'Plains', description: 'The common one'}],
          multiple: false,
        });
        const answered = await db.questions.createQuestion({
          taskId: task.id,
          text: 'Zebra or horse?',
          options: [],
          multiple: false,
        });
        await db.questions.updateQuestion(answered.id, {
          customAnswer: 'A donkey',
          answeredAt: t(3),
        });
        await db.goals.createGoal({
          taskId: task.id,
          text: 'A zebra pays',
          description: '',
        });
        await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Zebra first',
          description: '',
        });
        await newItem(task.id, 'Schema');
        const item = await newItem(task.id, 'Zebra table');
        await db.workItems.updateWorkItem(item.id, {status: 'done'});
        const test = await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'A zebra is saved',
          expected: 'It has stripes',
        });
        await db.testCases.updateTestCase(test.id, {status: 'passed'});

        const hits = await search('zebra');

        expect(
          hits.map(h => [h.kind, h.number, h.workItemNumber, h.status]),
        ).toEqual([
          ['goal', 1, null, null],
          ['milestone', 1, null, null],
          ['question', 2, null, 'answered'],
          ['question', 1, null, 'open'],
          ['test_case', 1, 2, 'passed'],
          ['work_item', 2, null, 'done'],
        ]);
        expect(new Set(hits.map(h => h.task?.id))).toEqual(new Set([task.id]));
        expect(new Set(hits.map(h => h.project?.id))).toEqual(
          new Set([project.id]),
        );
        expect(await found('plains common')).toEqual([
          'question: Which zebra?',
        ]);
        expect(await found('donkey')).toEqual(['question: Zebra or horse?']);
        expect(await found('stripes')).toEqual(['test_case: A zebra is saved']);
      });

      it('finds what a project has, but never what its envs and files say', async () => {
        const app = await newProject('zebra-app');
        await db.facts.upsertFact({
          projectId: app.id,
          key: 'zebra.port',
          label: 'Zebra port',
          value: '4200',
          labelIds: [],
        });
        await db.labels.createLabel({projectId: app.id, name: 'zebra'});
        await db.envs.createEnv({
          projectId: app.id,
          name: 'Zebra live',
          files: [{path: '.env', text: 'SECRET=giraffe'}],
        });
        const file = await db.projectFiles.createFile({
          projectId: app.id,
          path: 'certs/zebra.pem',
        });
        await db.fileVersions.createVersion({
          fileId: file.id,
          name: 'Default',
          content: Buffer.from('giraffe'),
        });

        expect((await found('zebra')).sort()).toEqual([
          'env: Zebra live',
          'fact: Zebra port',
          'file: certs/zebra.pem',
          'label: zebra',
          'project: zebra-app',
        ]);
        expect(await found('4200')).toEqual(['fact: Zebra port']);
        expect(await found('giraffe')).toEqual([]);
      });

      it('finds a workflow and its agents', async () => {
        const flow = await db.workflows.createWorkflow({name: 'Zebra flow'});
        const zoe = await db.workflowAgents.createAgent(
          agent(flow.id, 'Zebra keeper', {instructions: 'Feed them'}),
        );

        const hits = await search('zebra');

        expect(hits.map(h => [h.kind, h.id, h.workflow, h.agent])).toEqual([
          ['agent', zoe.id, {id: flow.id, name: 'Zebra flow'}, 'claude-code'],
          ['workflow', flow.id, {id: flow.id, name: 'Zebra flow'}, null],
        ]);
        expect(await found('feed')).toEqual(['agent: Zebra keeper']);
      });

      it('finds what was said on a task and in a chat, by whom and when', async () => {
        const {project, task} = await taskOf('Billing');
        const work = await newSession(project.id, task.id);
        const chat = await newSession(project.id);
        const loose = await newSession(null);
        const comment = await say(work.id, 'comment', {text: 'Zebra, please'});
        const reply = await say(work.id, 'message', {text: 'A zebra it is'});
        const asked = await say(chat.id, 'prompt', {text: 'Why a zebra?'});
        const alone = await say(loose.id, 'prompt', {text: 'Any zebra'});

        const hits = await search('zebra');

        expect(
          new Map(
            hits.map(h => [
              h.id,
              [h.kind, h.passage, h.task?.id, h.sessionId, h.agent, h.at],
            ]),
          ),
        ).toEqual(
          new Map([
            [
              comment.id,
              ['activity', 'Zebra, please', task.id, work.id, null, t(5)],
            ],
            [
              reply.id,
              [
                'activity',
                'A zebra it is',
                task.id,
                work.id,
                'claude-code',
                t(5),
              ],
            ],
            [
              asked.id,
              ['chat', 'Why a zebra?', undefined, chat.id, null, t(5)],
            ],
            [alone.id, ['chat', 'Any zebra', undefined, loose.id, null, t(5)]],
          ]),
        );
      });

      it('leaves out what an agent thought and ran, what the workflow sent it, answers told, and tukod’s notes', async () => {
        const {project, task} = await taskOf('Billing');
        const {id} = await newSession(project.id, task.id);
        await say(id, 'thought', {text: 'zebra'});
        await say(id, 'tool_update', {rawOutput: 'zebra'});
        await say(id, 'prompt', {text: 'zebra', source: {from: 'Workflow'}});
        await say(id, 'prompt', {text: 'zebra', answers: [{number: 1}]});
        await say(id, 'prompt', {
          text: 'Paint it\n\nThe zebra waits',
          note: 'The zebra waits',
        });

        expect(await found('zebra')).toEqual([]);
        expect(await found('paint')).toEqual(['activity: Paint it']);
      });

      it('puts those with it in their title first, then those of the project given', async () => {
        const one = await taskOf('Zebra one');
        const two = await taskOf('Zebra two');
        const said = await taskOf('Horses');
        await db.tasks.updateTask(said.task.id, {overview: 'Not a zebra'});

        expect(await found('zebra', two.project.id)).toEqual([
          'task: Zebra two',
          'task: Zebra one',
          'task: Horses',
        ]);
        expect((await found('zebra', one.project.id))[0]).toBe(
          'task: Zebra one',
        );
        expect(await found('zebra', said.project.id)).toEqual([
          expect.stringContaining('Zebra'),
          expect.stringContaining('Zebra'),
          'task: Horses',
        ]);
      });

      it('finds a task by its key or number first, as far as it is typed', async () => {
        const {project, task} = await taskOf('One');
        for (let n = 2; n <= 12; n += 1) {
          await db.tasks.createTask({
            projectId: project.id,
            title: `Task ${n}`,
            overview: '',
            scope: [],
            leftOut: '',
            type: 'feat',
            columnId: task.columnId,
          });
        }
        await db.tasks.updateTask(task.id, {overview: 'Like number 12'});

        const numbers = async (words: string) =>
          (await search(words)).map(h => h.task?.number);
        expect(await numbers('12')).toEqual([12, 1]);
        expect(await numbers(`${project.key}-1`)).toEqual([1, 10, 11, 12]);
        expect(await numbers('#2')).toEqual([2]);
        expect(await numbers('OTHER-2')).toEqual([]);
      });

      it('lists the questions that wait, those of the project given first, then the newest', async () => {
        const ask = async (taskId: string, text: string, minute: number) => {
          clockAt(minute);
          return db.questions.createQuestion({
            taskId,
            text,
            options: [],
            multiple: false,
          });
        };
        const one = await taskOf('One');
        const two = await taskOf('Two');
        const gone = await taskOf('Gone');
        await ask(one.task.id, 'First?', 1);
        await ask(two.task.id, 'Second?', 2);
        await ask(one.task.id, 'Third?', 3);
        const skipped = await ask(one.task.id, 'Skipped?', 4);
        const answered = await ask(one.task.id, 'Answered?', 5);
        await ask(gone.task.id, 'Cancelled?', 6);
        await db.questions.updateQuestion(skipped.id, {skippedAt: t(7)});
        await db.questions.updateQuestion(answered.id, {answeredAt: t(7)});
        await db.tasks.updateTask(gone.task.id, {cancelledAt: t(7)});

        const waiting = async (projectId: string | null, limit = 9) =>
          (await db.search.listWaiting({projectId, limit})).map(h => [
            h.title,
            h.task?.id,
            h.status,
          ]);

        expect(await waiting(null)).toEqual([
          ['Third?', one.task.id, 'open'],
          ['Second?', two.task.id, 'open'],
          ['First?', one.task.id, 'open'],
        ]);
        expect(await waiting(two.project.id, 2)).toEqual([
          ['Second?', two.task.id, 'open'],
          ['Third?', one.task.id, 'open'],
        ]);
      });

      it('lists what has the ids given, in their order, without what is gone', async () => {
        const {task, board} = await taskOf('Zebra');
        const item = await newItem(task.id, 'Paint');

        const listed = await db.search.listHits([
          item.id,
          'gone',
          board.id,
          task.id,
        ]);

        expect(listed.map(h => [h.kind, h.title, h.passage])).toEqual([
          ['work_item', 'Paint', null],
          ['workflow', 'Board', null],
          ['task', 'Zebra', null],
        ]);
        expect(await db.search.listHits([])).toEqual([]);
      });

      it('gives at most so many of a kind', async () => {
        const {task} = await taskOf('Zebra');
        for (const n of [1, 2, 3]) await newItem(task.id, `Zebra ${n}`);

        const hits = await db.search.search('zebra', {
          projectId: null,
          each: 2,
        });

        expect(hits.map(h => h.kind)).toEqual([
          'task',
          'work_item',
          'work_item',
        ]);
      });

      it('knows of a change at once, and of what is gone with its project', async () => {
        const {project, task} = await taskOf('Zebra');
        const item = await newItem(task.id, 'Paint');
        const test = await db.testCases.createTestCase({
          workItemId: item.id,
          text: 'Zebra dries',
          expected: '',
        });
        const {id} = await newSession(project.id, task.id);
        await say(id, 'message', {text: 'zebra'});
        const fact = {
          projectId: project.id,
          key: 'animal',
          label: 'Animal',
          value: 'zebra',
          labelIds: [],
        };
        await db.facts.upsertFact(fact);

        await db.tasks.updateTask(task.id, {title: 'Horse'});
        await db.testCases.deleteTestCase(test.id);
        await db.facts.upsertFact({...fact, value: 'horse'});

        expect(await found('zebra')).toEqual(['activity: zebra']);
        expect((await found('horse')).sort()).toEqual([
          'fact: Animal',
          'task: Horse',
        ]);

        await db.projects.deleteProject(project.id);

        expect(await found('zebra')).toEqual([]);
        expect(await found('horse')).toEqual([]);
      });
    });
  });
}
