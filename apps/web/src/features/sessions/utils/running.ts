import type {SessionRow} from '@tukod/ui';
import type {RunningSession} from '@/lib/api';

/**
 * What a running session is, as its row in the sessions list says it:
 * `TUK-12 · Build · W2` for a work item's agent (task key · agent · item),
 * `linkhq · Chat` for a project's chat, `tukod · Chat` for a chat with no
 * project. What it doesn't know is left out.
 */
export function rowOf(session: RunningSession): SessionRow {
  const name =
    session.task === null
      ? `${session.project?.name ?? 'tukod'} · Chat`
      : [
          session.task.key,
          session.agent,
          session.workItem === null ? null : `W${session.workItem}`,
        ]
          .filter(part => part !== null)
          .join(' · ');
  return {
    id: session.sessionId,
    projectKey: session.project?.key ?? 'tukod',
    name,
    status: session.status,
  };
}

/**
 * Where a session opens: a chat in its project with the dock open on it, or
 * one with no project, `null`, on the workflows' pages; a work item's agent
 * on that work item's page; an agent between items on its task's board.
 */
export type SessionPlace =
  | {kind: 'chat'; projectId: string | null; sessionId: string}
  | {kind: 'item'; projectId: string; taskId: string; number: number}
  | {kind: 'board'; projectId: string; taskId: string};

export function placeOf(session: RunningSession): SessionPlace {
  if (session.project === null || session.task === null) {
    return {
      kind: 'chat',
      projectId: session.project?.id ?? null,
      sessionId: session.sessionId,
    };
  }
  const projectId = session.project.id;
  if (session.workItem === null) {
    return {kind: 'board', projectId, taskId: session.task.id};
  }
  return {
    kind: 'item',
    projectId,
    taskId: session.task.id,
    number: session.workItem,
  };
}
