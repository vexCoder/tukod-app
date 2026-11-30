import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {
  Database,
  NewColumn,
  NewTransition,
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

    /** A project with the usual board, and a task in it. */
    /** A manual, not-started column of a workflow, with nothing to run. */
    const column = (
      workflowId: string,
      name: string,
      changes: Partial<NewColumn> = {},
    ): NewColumn => ({
      workflowId,
      name,
      x: 0,
      y: 0,
      kind: 'manual',
      category: 'unstarted',
      color: 'gray',
      prompt: '',
      canEdit: false,
      session: 'item',
      onEnter: [],
      onLeave: [],
      ...changes,
    });

    /** A manual transition with nothing to run. */
    const transition = (
      workflowId: string,
      fromColumnId: string,
      toColumnId: string,
      changes: Partial<NewTransition> = {},
    ): NewTransition => ({
      workflowId,
      fromColumnId,
      toColumnId,
      name: 'Go',
      trigger: 'manual',
      prompt: '',
      formLabel: null,
      before: [],
      after: [],
      ...changes,
    });

    /** A project with a task in it, on a board of Todo and Done. */
    const newTask = async (title = 'Sessions') => {
      const project = await newProject(`app-${title}`);
      const task = await db.tasks.createTask({
        projectId: project.id,
        title,
        goal: 'Talk to the agent',
        scope: 'No UI',
        type: 'feat',
      });
      const board = await db.workflows.createWorkflow({
        name: 'Board',
        taskId: task.id,
      });
      const columns = [
        await db.columns.createColumn(column(board.id, 'Todo')),
        await db.columns.createColumn(
          column(board.id, 'Done', {category: 'done'}),
        ),
      ];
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
        const {project, task} = await newTask();
        const tag = await db.tags.createTag({
          projectId: project.id,
          name: 'db',
        });
        await db.facts.upsertFact({
          projectId: project.id,
          key: 'rule.no-xero',
          label: 'Never call Xero',
          value: "It's production",
          tagIds: [tag.id],
        });

        await db.projects.deleteProject(project.id);

        expect(await db.facts.listFactsByProject(project.id)).toEqual([]);
        expect(await db.tags.getTag(tag.id)).toBeNull();
        expect(await db.workflows.getWorkflowByTask(task.id)).toBeNull();
        expect(await db.tasks.getTask(task.id)).toBeNull();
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

        expect(tag).toEqual({
          id: tag.id,
          projectId: app.id,
          name: 'db',
          createdAt: t(0),
          updatedAt: t(0),
        });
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

      it('renames a tag, and stamps when', async () => {
        const app = await newProject('app');
        const tag = await db.tags.createTag({
          projectId: app.id,
          name: 'db',
        });
        clockAt(3);

        expect(await db.tags.updateTag(tag.id, {name: 'database'})).toBe(true);
        expect(await db.tags.getTag(tag.id)).toMatchObject({
          name: 'database',
          createdAt: t(0),
          updatedAt: t(3),
        });
        expect(await db.tags.updateTag('nope', {name: 'x'})).toBe(false);
      });

      it('takes a deleted tag off every fact and work item that has it', async () => {
        const {project, columns, task} = await newTask();
        const dbTag = await db.tags.createTag({
          projectId: project.id,
          name: 'db',
        });
        const uiTag = await db.tags.createTag({
          projectId: project.id,
          name: 'ui',
        });
        await db.facts.upsertFact({
          projectId: project.id,
          key: 'folder.web',
          label: 'web/',
          value: 'x',
          tagIds: [dbTag.id, uiTag.id],
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [],
          tagIds: [uiTag.id, dbTag.id],
        });

        expect(await db.tags.deleteTag(dbTag.id)).toBe(true);

        expect(
          (await db.facts.getFactByKey(project.id, 'folder.web'))?.tagIds,
        ).toEqual([uiTag.id]);
        expect((await db.workItems.getWorkItem(item.id))?.tagIds).toEqual([
          uiTag.id,
        ]);
        expect(await db.tags.getTag(dbTag.id)).toBeNull();
        expect(await db.tags.deleteTag(dbTag.id)).toBe(false);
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
      it('creates saved workflows and boards, and lists only the saved ones, oldest first', async () => {
        const {task} = await newTask();
        const first = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        clockAt(1);
        const second = await db.workflows.createWorkflow({
          name: 'Bug fix',
          taskId: null,
        });
        const board = await db.workflows.getWorkflowByTask(task.id);

        expect(first).toEqual({
          id: first.id,
          name: 'Default',
          taskId: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(await db.workflows.listWorkflows()).toEqual([first, second]);
        expect(board).toMatchObject({name: 'Board', taskId: task.id});
        expect(await db.workflows.getWorkflow(first.id)).toEqual(first);
        expect(await db.workflows.getWorkflow('nope')).toBeNull();
      });

      it('lists saved workflows made in the same moment in the order they were made', async () => {
        const names = ['one', 'two', 'three', 'four', 'five', 'six'];
        for (const name of names) {
          await db.workflows.createWorkflow({name, taskId: null});
        }

        expect((await db.workflows.listWorkflows()).map(w => w.name)).toEqual(
          names,
        );
      });

      it('renames a workflow, and deletes it with its columns and transitions', async () => {
        const workflow = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        const done = await db.columns.createColumn(column(workflow.id, 'Done'));
        const way = await db.transitions.createTransition(
          transition(workflow.id, todo.id, done.id),
        );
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
        expect(await db.transitions.getTransition(way.id)).toBeNull();
        expect(await db.workflows.deleteWorkflow(workflow.id)).toBe(false);
        expect(await db.workflows.updateWorkflow('nope', {name: 'x'})).toBe(
          false,
        );
      });

      it('refuses a second board for a task, and goes with its task', async () => {
        const {task, board} = await newTask();

        await expect(
          db.workflows.createWorkflow({name: 'Again', taskId: task.id}),
        ).rejects.toBeInstanceOf(Error);
        await db.tasks.deleteTask(task.id);
        expect(await db.workflows.getWorkflow(board.id)).toBeNull();
      });

      it('adds columns at the right end, with everything they carry, and lists them left to right', async () => {
        const workflow = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        const other = await db.workflows.createWorkflow({
          name: 'Other',
          taskId: null,
        });

        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        await db.columns.createColumn(column(other.id, 'Elsewhere'));
        const building = await db.columns.createColumn(
          column(workflow.id, 'In progress', {
            x: 240,
            y: 16,
            kind: 'agent',
            category: 'started',
            color: 'amber',
            prompt: 'Build it.',
            canEdit: true,
            session: 'column',
            onEnter: [{type: 'send_prompt', text: 'Start with {task.key}.'}],
            onLeave: [{type: 'test_cases_passed'}],
          }),
        );

        expect(building).toEqual({
          id: building.id,
          workflowId: workflow.id,
          name: 'In progress',
          position: 2,
          x: 240,
          y: 16,
          kind: 'agent',
          category: 'started',
          color: 'amber',
          prompt: 'Build it.',
          canEdit: true,
          session: 'column',
          onEnter: [{type: 'send_prompt', text: 'Start with {task.key}.'}],
          onLeave: [{type: 'test_cases_passed'}],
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

      it('changes a column, and deletes it with its transitions', async () => {
        const workflow = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        const todo = await db.columns.createColumn(column(workflow.id, 'Todo'));
        const done = await db.columns.createColumn(column(workflow.id, 'Done'));
        const way = await db.transitions.createTransition(
          transition(workflow.id, todo.id, done.id),
        );
        clockAt(3);

        expect(
          await db.columns.updateColumn(todo.id, {
            name: 'Backlog',
            x: 10,
            color: 'teal',
            onEnter: [{type: 'send_prompt', text: 'Hi'}],
          }),
        ).toBe(true);
        expect(await db.columns.getColumn(todo.id)).toMatchObject({
          name: 'Backlog',
          x: 10,
          color: 'teal',
          onEnter: [{type: 'send_prompt', text: 'Hi'}],
          updatedAt: t(3),
        });
        expect(await db.columns.deleteColumn(done.id)).toBe(true);
        expect(await db.transitions.getTransition(way.id)).toBeNull();
        expect(await db.columns.deleteColumn(done.id)).toBe(false);
        expect(await db.columns.updateColumn('nope', {name: 'x'})).toBe(false);
      });

      it("won't delete a column while a work item is in it", async () => {
        const {columns, task} = await newTask();
        const todo = columns[0]?.id as string;
        await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: todo,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });

        await expect(db.columns.deleteColumn(todo)).rejects.toBeInstanceOf(
          Error,
        );
        expect(await db.columns.getColumn(todo)).not.toBeNull();
      });

      it('adds transitions with everything they carry, one each way between two columns', async () => {
        const {columns, board} = await newTask();
        const [todo, done] = columns.map(c => c.id) as [string, string];

        const start = await db.transitions.createTransition(
          transition(board.id, todo, done, {
            name: 'Finish',
            trigger: 'agent_finished',
            prompt: 'Wrap it up.',
            formLabel: 'Anything else?',
            before: [{type: 'run_check', command: null}],
            after: [{type: 'questions_answered'}, {type: 'approve'}],
          }),
        );
        clockAt(1);
        const back = await db.transitions.createTransition(
          transition(board.id, done, todo),
        );

        expect(start).toEqual({
          id: start.id,
          workflowId: board.id,
          fromColumnId: todo,
          toColumnId: done,
          name: 'Finish',
          trigger: 'agent_finished',
          prompt: 'Wrap it up.',
          formLabel: 'Anything else?',
          before: [{type: 'run_check', command: null}],
          after: [{type: 'questions_answered'}, {type: 'approve'}],
          createdAt: t(0),
          updatedAt: t(0),
        });
        expect(
          await db.transitions.listTransitionsByWorkflow(board.id),
        ).toEqual([start, back]);
        await expect(
          db.transitions.createTransition(transition(board.id, todo, done)),
        ).rejects.toBeInstanceOf(Error);
      });

      it('lists transitions made in the same moment in the order they were made, and copies them in that order', async () => {
        const workflow = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        const ids = [];
        for (const name of ['a', 'b', 'c', 'd', 'e']) {
          ids.push(
            (await db.columns.createColumn(column(workflow.id, name))).id,
          );
        }
        const names = ['one', 'two', 'three', 'four', 'five', 'six'];
        const pairs = [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 0],
          [1, 0],
        ];
        for (const [at, [from, to]] of pairs.entries()) {
          await db.transitions.createTransition(
            transition(
              workflow.id,
              ids[from as number] as string,
              ids[to as number] as string,
              {
                name: names[at] as string,
              },
            ),
          );
        }

        const listed = await db.transitions.listTransitionsByWorkflow(
          workflow.id,
        );
        const copy = await db.workflows.copyWorkflow(workflow.id, {
          name: 'Copy',
          taskId: null,
        });

        expect(listed.map(w => w.name)).toEqual(names);
        expect(
          (await db.transitions.listTransitionsByWorkflow(copy.id)).map(
            w => w.name,
          ),
        ).toEqual(names);
      });

      it('changes and deletes a transition', async () => {
        const {columns, board} = await newTask();
        const [todo, done] = columns.map(c => c.id) as [string, string];
        const way = await db.transitions.createTransition(
          transition(board.id, todo, done),
        );
        clockAt(4);

        expect(
          await db.transitions.updateTransition(way.id, {
            name: 'Ship',
            trigger: 'auto',
            after: [{type: 'test_cases_passed'}],
          }),
        ).toBe(true);
        expect(await db.transitions.getTransition(way.id)).toMatchObject({
          name: 'Ship',
          trigger: 'auto',
          after: [{type: 'test_cases_passed'}],
          updatedAt: t(4),
        });
        expect(await db.transitions.deleteTransition(way.id)).toBe(true);
        expect(await db.transitions.getTransition(way.id)).toBeNull();
        expect(await db.transitions.deleteTransition(way.id)).toBe(false);
        expect(await db.transitions.updateTransition('nope', {name: 'x'})).toBe(
          false,
        );
      });

      it('copies a workflow whole, its transitions pointing at the copied columns', async () => {
        const {task} = await newTask();
        const saved = await db.workflows.createWorkflow({
          name: 'Default',
          taskId: null,
        });
        const todo = await db.columns.createColumn(
          column(saved.id, 'Todo', {x: 5}),
        );
        const doing = await db.columns.createColumn(
          column(saved.id, 'Doing', {
            kind: 'agent',
            prompt: 'Do it.',
            color: 'indigo',
          }),
        );
        await db.transitions.createTransition(
          transition(saved.id, todo.id, doing.id, {
            name: 'Start',
            after: [{type: 'send_prompt', text: 'Go.'}],
          }),
        );
        await db.tasks.deleteTask(task.id);
        const {task: other} = await newTask('Other');
        await db.workflows.deleteWorkflow(
          (await db.workflows.getWorkflowByTask(other.id))?.id as string,
        );
        clockAt(6);

        const copy = await db.workflows.copyWorkflow(saved.id, {
          name: 'Board',
          taskId: other.id,
        });

        const columns = await db.columns.listColumnsByWorkflow(copy.id);
        const ways = await db.transitions.listTransitionsByWorkflow(copy.id);
        expect(copy).toMatchObject({name: 'Board', taskId: other.id});
        expect(
          columns.map(c => [
            c.name,
            c.position,
            c.x,
            c.kind,
            c.prompt,
            c.color,
          ]),
        ).toEqual([
          ['Todo', 1, 5, 'manual', '', 'gray'],
          ['Doing', 2, 0, 'agent', 'Do it.', 'indigo'],
        ]);
        expect(
          columns.every(c => c.createdAt.getTime() === t(6).getTime()),
        ).toBe(true);
        expect(ways).toHaveLength(1);
        expect(ways[0]).toMatchObject({
          name: 'Start',
          fromColumnId: columns[0]?.id,
          toColumnId: columns[1]?.id,
          after: [{type: 'send_prompt', text: 'Go.'}],
        });
        expect(await db.columns.listColumnsByWorkflow(saved.id)).toHaveLength(
          2,
        );
      });

      it('seeds a saved workflow only while there are none, even when asked at once', async () => {
        const plain = {
          x: 0,
          y: 0,
          kind: 'manual' as const,
          prompt: '',
          canEdit: false,
          color: 'gray' as const,
          session: 'item' as const,
          onEnter: [],
          onLeave: [],
        };
        const shape: WorkflowShape = {
          columns: [
            {...plain, ref: 'todo', name: 'Todo', category: 'unstarted'},
            {...plain, ref: 'done', name: 'Done', category: 'done'},
          ],
          transitions: [
            {
              from: 'todo',
              to: 'done',
              name: 'Finish',
              trigger: 'manual',
              prompt: '',
              formLabel: null,
              before: [],
              after: [],
            },
          ],
        };

        const [one, two] = await Promise.all([
          db.workflows.seedWorkflow('Default', shape),
          db.workflows.seedWorkflow('Default', shape),
        ]);
        const later = await db.workflows.seedWorkflow('Default', shape);

        const seeded = [one, two].filter(w => w !== null);
        expect(seeded).toHaveLength(1);
        expect(later).toBeNull();
        expect((await db.workflows.listWorkflows()).map(w => w.name)).toEqual([
          'Default',
        ]);
        const id = seeded[0]?.id as string;
        const columns = await db.columns.listColumnsByWorkflow(id);
        expect(columns.map(c => [c.name, c.category])).toEqual([
          ['Todo', 'unstarted'],
          ['Done', 'done'],
        ]);
        expect(
          (await db.transitions.listTransitionsByWorkflow(id)).map(w => [
            w.fromColumnId,
            w.toColumnId,
          ]),
        ).toEqual([[columns[0]?.id, columns[1]?.id]]);
      });
    });

    describe('pending moves', () => {
      it('keeps the transition a work item waits to move along, and forgets it when the transition goes', async () => {
        const {columns, task, board} = await newTask();
        const [todo, done] = columns.map(c => c.id) as [string, string];
        const way = await db.transitions.createTransition(
          transition(board.id, todo, done),
        );
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: todo,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });

        clockAt(1);
        const waiting = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'API',
          description: '',
          columnId: todo,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });
        expect(await db.workItems.listWorkItemsWithPendingMoves()).toEqual([]);

        await db.workItems.updateWorkItem(waiting.id, {
          pendingTransitionId: way.id,
        });
        await db.workItems.updateWorkItem(item.id, {
          pendingTransitionId: way.id,
        });
        expect(
          (await db.workItems.getWorkItem(item.id))?.pendingTransitionId,
        ).toBe(way.id);
        expect(
          (await db.workItems.listWorkItemsWithPendingMoves()).map(i => i.id),
        ).toEqual([item.id, waiting.id]);
        await db.workItems.updateWorkItem(waiting.id, {
          pendingTransitionId: null,
        });
        expect(
          (await db.workItems.listWorkItemsWithPendingMoves()).map(i => i.id),
        ).toEqual([item.id]);
        await db.transitions.deleteTransition(way.id);
        expect(
          (await db.workItems.getWorkItem(item.id))?.pendingTransitionId,
        ).toBeNull();
      });
    });

    describe('test cases', () => {
      const newItem = async () => {
        const {columns, task} = await newTask();
        return db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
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
          goal: 'Talk to the agent',
          scope: 'No UI',
          type: 'feat',
        });

        expect(task).toEqual({
          id: task.id,
          projectId: app.id,
          number: 1,
          title: 'Sessions',
          goal: 'Talk to the agent',
          scope: 'No UI',
          type: 'feat',
          cancelledAt: null,
          worktreePath: null,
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
            goal: '',
            scope: '',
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
            goal: '',
            scope: '',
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

      it('changes, cancels and restores a task, and stamps when', async () => {
        const {task} = await newTask();
        clockAt(4);

        expect(
          await db.tasks.updateTask(task.id, {
            goal: 'Talk to any agent',
            type: 'refactor',
            cancelledAt: t(4),
          }),
        ).toBe(true);
        expect(await db.tasks.getTask(task.id)).toEqual({
          ...task,
          goal: 'Talk to any agent',
          type: 'refactor',
          cancelledAt: t(4),
          updatedAt: t(4),
        });

        await db.tasks.updateTask(task.id, {cancelledAt: null});
        expect((await db.tasks.getTask(task.id))?.cancelledAt).toBeNull();
        expect(await db.tasks.updateTask('nope', {title: 'x'})).toBe(false);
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
        const {columns, task} = await newTask();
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
          columnId: columns[0]?.id as string,
          milestoneId: milestone.id,
          goalIds: [goal.id],
          tagIds: [],
        });

        expect(await db.tasks.deleteTask(task.id)).toBe(true);

        expect(await db.tasks.getTask(task.id)).toBeNull();
        expect(await db.questions.getQuestion(question.id)).toBeNull();
        expect(await db.milestones.getMilestone(milestone.id)).toBeNull();
        expect(await db.goals.getGoal(goal.id)).toBeNull();
        expect(await db.workItems.getWorkItem(item.id)).toBeNull();
        expect(await db.tasks.deleteTask(task.id)).toBe(false);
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
        const {project, columns, task} = await newTask();
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });
        const asking = await db.sessions.createSession({
          projectId: project.id,
          workItemId: item.id,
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

      it('keeps a question, unlinked, when the session or work item that asked it goes', async () => {
        const {project, columns, task} = await newTask();
        const itemNamed = (title: string) =>
          db.workItems.createWorkItem({
            taskId: task.id,
            title,
            description: '',
            columnId: columns[0]?.id as string,
            milestoneId: null,
            goalIds: [],
            tagIds: [],
          });
        const linked = await itemNamed('Schema');
        // A session goes only with its work item or its project.
        const other = await itemNamed('API');
        const asking = await db.sessions.createSession({
          projectId: project.id,
          workItemId: other.id,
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

        await db.workItems.deleteWorkItem(other.id);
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
        const {columns, task} = await newTask();
        const milestone = await db.milestones.createMilestone({
          taskId: task.id,
          title: 'Backend',
          description: '',
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: milestone.id,
          goalIds: [],
          tagIds: [],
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
        const {columns, task} = await newTask();
        const goal = await db.goals.createGoal({
          taskId: task.id,
          text: 'x',
          description: '',
        });
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [goal.id],
          tagIds: [],
        });

        expect(await db.goals.deleteGoal(goal.id)).toBe(true);

        expect((await db.workItems.getWorkItem(item.id))?.goalIds).toEqual([]);
        expect(await db.goals.deleteGoal(goal.id)).toBe(false);
      });
    });

    describe('work items', () => {
      /** A task with a goal, a question, a milestone and two tags to link to. */
      const planned = async () => {
        const {project, columns, task} = await newTask();
        const [todo, done] = columns as [
          (typeof columns)[number],
          (typeof columns)[number],
        ];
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
        const tags = [
          await db.tags.createTag({projectId: project.id, name: 'db'}),
          await db.tags.createTag({projectId: project.id, name: 'ui'}),
        ];
        const item = (title: string) => ({
          taskId: task.id,
          title,
          description: `${title} it`,
          columnId: todo.id,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });
        return {task, todo, done, goals, milestone, tags, item};
      };

      it('numbers work items per task, with their links in the order given', async () => {
        const {task, todo, goals, milestone, tags, item} = await planned();

        const first = await db.workItems.createWorkItem({
          ...item('Schema'),
          milestoneId: milestone.id,
          goalIds: [goals[1]?.id as string, goals[0]?.id as string],
          tagIds: [tags[1]?.id as string, tags[0]?.id as string],
        });
        const second = await db.workItems.createWorkItem(item('Service'));

        const expected = {
          id: first.id,
          taskId: task.id,
          number: 1,
          title: 'Schema',
          description: 'Schema it',
          columnId: todo.id,
          milestoneId: milestone.id,
          goalIds: [goals[1]?.id, goals[0]?.id],
          tagIds: [tags[1]?.id, tags[0]?.id],
          approvedAt: null,
          outcome: null,
          pendingTransitionId: null,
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

      it('moves, approves and changes a work item, replacing only the links given', async () => {
        const {done, goals, tags, item} = await planned();
        const created = await db.workItems.createWorkItem({
          ...item('Schema'),
          goalIds: [goals[0]?.id as string],
          tagIds: [tags[0]?.id as string],
        });
        clockAt(6);

        expect(
          await db.workItems.updateWorkItem(created.id, {
            columnId: done.id,
            approvedAt: t(6),
            goalIds: [goals[1]?.id as string, goals[0]?.id as string],
            tagIds: [],
          }),
        ).toBe(true);

        expect(await db.workItems.getWorkItem(created.id)).toEqual({
          ...created,
          columnId: done.id,
          approvedAt: t(6),
          goalIds: [goals[1]?.id, goals[0]?.id],
          tagIds: [],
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

      it('keeps a work item in no column while the board has none', async () => {
        const {done, item} = await planned();

        const created = await db.workItems.createWorkItem({
          ...item('Schema'),
          columnId: null,
        });
        expect(created.columnId).toBeNull();
        expect((await db.workItems.getWorkItem(created.id))?.columnId).toBe(
          null,
        );

        await db.workItems.updateWorkItem(created.id, {columnId: done.id});
        expect((await db.workItems.getWorkItem(created.id))?.columnId).toBe(
          done.id,
        );
      });

      it('deletes a work item, and keeps what it linked to', async () => {
        const {task, goals, tags, item} = await planned();
        const {id} = await db.workItems.createWorkItem({
          ...item('Schema'),
          goalIds: [goals[0]?.id as string],
          tagIds: [tags[0]?.id as string],
        });

        expect(await db.workItems.deleteWorkItem(id)).toBe(true);

        expect(await db.workItems.listWorkItemsByTask(task.id)).toEqual([]);
        expect(await db.goals.listGoalsByTask(task.id)).toHaveLength(2);
        expect(await db.workItems.deleteWorkItem(id)).toBe(false);
      });
    });

    describe('sessions', () => {
      it("creates a project's session, stamped now, and finds it again", async () => {
        const app = await newProject('app');

        const session = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
          agent: 'claude-code',
        });

        expect(session).toEqual({
          id: session.id,
          projectId: app.id,
          workItemId: null,
          columnId: null,
          agent: 'claude-code',
          agentSessionId: null,
          createdAt: t(0),
          updatedAt: t(0),
        });
        clockAt(1);
        const second = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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

      it("keeps the column a work item's session belongs to, and forgets it when the column goes", async () => {
        const {project, columns, task} = await newTask();
        const [todo, done] = columns.map(c => c.id) as [string, string];
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: todo,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });

        const reviewer = await db.sessions.createSession({
          projectId: project.id,
          workItemId: item.id,
          columnId: done,
          agent: 'claude-code',
        });

        expect(reviewer.columnId).toBe(done);
        expect((await db.sessions.getSession(reviewer.id))?.columnId).toBe(
          done,
        );
        await db.columns.deleteColumn(done);
        expect(
          (await db.sessions.getSession(reviewer.id))?.columnId,
        ).toBeNull();
      });

      it("keeps a work item's sessions apart from the project's, oldest first", async () => {
        const {project, columns, task} = await newTask();
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });
        const builder = await db.sessions.createSession({
          projectId: project.id,
          workItemId: item.id,
          agent: 'claude-code',
        });
        clockAt(1);
        const reviewer = await db.sessions.createSession({
          projectId: project.id,
          workItemId: item.id,
          agent: 'claude-code',
        });
        const own = await db.sessions.createSession({
          projectId: project.id,
          workItemId: null,
          agent: 'claude-code',
        });

        expect(await db.sessions.listSessionsByWorkItem(item.id)).toEqual([
          builder,
          reviewer,
        ]);
        expect(await db.sessions.listSessionsByProject(project.id)).toEqual([
          own,
        ]);
        await db.workItems.deleteWorkItem(item.id);
        expect(await db.sessions.getSession(builder.id)).toBeNull();
      });

      it("lists a work item's sessions made in the same moment in the order they were made", async () => {
        const {project, columns, task} = await newTask();
        const item = await db.workItems.createWorkItem({
          taskId: task.id,
          title: 'Schema',
          description: '',
          columnId: columns[0]?.id as string,
          milestoneId: null,
          goalIds: [],
          tagIds: [],
        });
        const made = [];
        for (let n = 0; n < 6; n += 1) {
          made.push(
            await db.sessions.createSession({
              projectId: project.id,
              workItemId: item.id,
              agent: 'claude-code',
            }),
          );
        }

        expect(
          (await db.sessions.listSessionsByWorkItem(item.id)).map(s => s.id),
        ).toEqual(made.map(s => s.id));
      });

      it("keeps the agent's own id once it has one, and stamps when", async () => {
        const app = await newProject('app');
        const {id} = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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
          workItemId: null,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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
          workItemId: null,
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
          workItemId: null,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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
          workItemId: null,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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
          workItemId: null,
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
          workItemId: null,
          agent: 'claude-code',
        });
        const two = await db.sessions.createSession({
          projectId: app.id,
          workItemId: null,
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
          workItemId: null,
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
  });
}
