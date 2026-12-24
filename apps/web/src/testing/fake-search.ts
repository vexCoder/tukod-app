// Finding what the kept API holds by its words, as the real search does: the
// same kinds, the same words for each, title matches first, then the project
// the person is in.
import type {Found, SessionEvent} from '@/lib/api';
import type {FakeBackend} from './fake-backend';

/** Something that can be found, and all its words. */
interface Doc {
  found: Found;
  body: string;
  projectId: string | null;
}

/** The kinds in the order they come. */
const KINDS: ReadonlyArray<Found['kind']> = [
  'task',
  'question',
  'goal',
  'milestone',
  'work_item',
  'test_case',
  'activity',
  'project',
  'chat',
  'fact',
  'label',
  'env',
  'file',
  'workflow',
  'agent',
];

const wordsIn = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether each of the words starts one of the text's. */
const has = (text: string, words: string) => {
  const within = wordsIn(text);
  return wordsIn(words).every(w => within.some(t => t.startsWith(w)));
};

/** What was said in an event, by the person or an agent; `null` for the rest. */
function saidIn({type, data}: SessionEvent): string | null {
  const {text, answers, source} = data as {
    text?: string;
    answers?: unknown;
    source?: {from?: string};
  };
  if (type === 'comment' || type === 'message') return text ?? null;
  if (type !== 'prompt' || answers || source?.from === 'Workflow') return null;
  return text ?? null;
}

function docsOf(backend: FakeBackend): Doc[] {
  const docs: Doc[] = [];
  const add = (
    kind: Found['kind'],
    id: string,
    title: string,
    body: string,
    {
      taskId,
      projectId,
      ...more
    }: Partial<Found> & {
      taskId?: string | null;
      projectId?: string | null;
    } = {},
  ) => {
    const task = backend.tasks.find(t => t.id === taskId);
    const project = backend.projects.find(
      p => p.id === (task?.projectId ?? projectId),
    );
    const column = backend.columns.find(c => c.id === task?.columnId);
    docs.push({
      body,
      projectId: project?.id ?? null,
      found: {
        kind,
        id,
        title,
        passage: null,
        project: project
          ? {id: project.id, key: project.key, name: project.name}
          : null,
        task:
          task && project
            ? {
                id: task.id,
                key: `${project.key}-${task.number}`,
                title: task.title,
                column: column
                  ? {name: column.name, color: column.color}
                  : null,
              }
            : null,
        number: null,
        workItemNumber: null,
        status: null,
        workflow: null,
        sessionId: null,
        agent: null,
        at: null,
        ...more,
      },
    });
  };
  for (const p of backend.projects) {
    add('project', p.id, p.name, `${p.key}\n${p.path}`, {projectId: p.id});
  }
  for (const f of backend.facts) {
    add('fact', f.id, f.label, `${f.key}\n${f.value}`, f);
  }
  for (const l of backend.labels) add('label', l.id, l.name, '', l);
  for (const e of backend.envs) add('env', e.id, e.name, '', e);
  for (const f of backend.files) add('file', f.id, f.path, '', f);
  for (const w of backend.workflows) {
    add('workflow', w.id, w.name, '', {workflow: {id: w.id, name: w.name}});
  }
  for (const a of backend.agents) {
    const workflow = backend.workflows.find(w => w.id === a.workflowId)!;
    add('agent', a.id, a.name, a.instructions, {
      workflow: {id: workflow.id, name: workflow.name},
      agent: a.agent,
    });
  }
  for (const t of backend.tasks) {
    add('task', t.id, t.title, `${t.overview}\n${t.leftOut}`, {taskId: t.id});
  }
  for (const q of backend.questions) {
    const status = q.skippedAt ? 'skipped' : q.answeredAt ? 'answered' : 'open';
    add('question', q.id, q.text, q.customAnswer ?? '', {
      taskId: q.taskId,
      number: q.number,
      status,
    });
  }
  for (const m of backend.milestones) {
    add('milestone', m.id, m.title, m.description, {
      taskId: m.taskId,
      number: m.number,
    });
  }
  for (const g of backend.goals) {
    add('goal', g.id, g.text, g.description, {
      taskId: g.taskId,
      number: g.number,
    });
  }
  for (const w of backend.workItems) {
    add('work_item', w.id, w.title, `${w.description}\n${w.outcome ?? ''}`, {
      taskId: w.taskId,
      number: w.number,
      status: w.status,
    });
  }
  for (const c of backend.testCases) {
    const item = backend.workItems.find(w => w.id === c.workItemId);
    add('test_case', c.id, c.text, c.expected, {
      taskId: item?.taskId ?? null,
      number: c.number,
      workItemNumber: item?.number ?? null,
      status: c.status,
    });
  }
  for (const event of backend.events) {
    const said = saidIn(event);
    const session = backend.sessions.find(s => s.id === event.sessionId);
    if (said === null || !session) continue;
    add(session.taskId === null ? 'chat' : 'activity', event.id, '', said, {
      taskId: session.taskId,
      projectId: session.projectId,
      sessionId: session.id,
      agent: event.type === 'message' ? session.agent : null,
      at: event.createdAt,
    });
  }
  return docs;
}

const byKind = (a: Doc, b: Doc) =>
  KINDS.indexOf(a.found.kind) - KINDS.indexOf(b.found.kind);

export function searchIn(
  backend: FakeBackend,
  words: string,
  projectId: string | null,
): Found[] {
  if (wordsIn(words).length === 0) return [];
  const named = (doc: Doc) =>
    doc.found.kind === 'task' &&
    doc.found.task!.key.toLowerCase() === words.trim().toLowerCase();
  const rank = (doc: Doc) =>
    named(doc)
      ? 0
      : (has(doc.found.title, words) ? 1 : 3) +
        (doc.projectId === projectId ? 0 : 1);
  return docsOf(backend)
    .filter(d => named(d) || has(`${d.found.title}\n${d.body}`, words))
    .sort((a, b) => byKind(a, b) || rank(a) - rank(b))
    .map(({found, body}) =>
      found.title !== '' && has(found.title, words)
        ? found
        : {...found, passage: body.replace(/\s+/g, ' ').trim()},
    );
}

export function waitingIn(
  backend: FakeBackend,
  projectId: string | null,
): Found[] {
  const inProject = (doc: Doc) => (doc.projectId === projectId ? 0 : 1);
  return docsOf(backend)
    .filter(({found}) => {
      const task = backend.tasks.find(t => t.id === found.task?.id);
      return found.status === 'open' && !task?.cancelledAt && !task?.archivedAt;
    })
    .reverse()
    .sort((a, b) => inProject(a) - inProject(b))
    .slice(0, 5)
    .map(d => d.found);
}

export function foundIn(backend: FakeBackend, ids: readonly string[]): Found[] {
  const docs = docsOf(backend);
  return ids.flatMap(id => docs.find(d => d.found.id === id)?.found ?? []);
}
