// Records as the API sends them, for the tasks feature's unit tests: a work
// item on its board, one of its named agents' sessions, and a board column.
// Each is what the backend would send with nothing set, changed as asked.
import type {BoardWorkItem, Column, SessionStatus, WorkItem} from '@/lib/api';

const at = new Date('2026-11-30T14:04:00');

/** W`number` of task-1, in no column, with nothing on it yet. */
export function workItem(
  number: number,
  fields: Partial<WorkItem> = {},
): WorkItem {
  return {
    id: `item-${number}`,
    taskId: 'task-1',
    number,
    title: `W${number}`,
    description: '',
    columnId: null,
    milestoneId: null,
    goalIds: [],
    tagIds: [],
    outcome: null,
    worktreePath: null,
    sendCounts: {},
    heldSend: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

/** W`number` on its board: no sessions, nothing failed or held, no test cases. */
export function boardItem(
  number: number,
  fields: Partial<BoardWorkItem> = {},
): BoardWorkItem {
  return {
    ...workItem(number),
    sessions: [],
    failure: null,
    tests: {passed: 0, total: 0},
    held: null,
    ...fields,
  };
}

/** A session of Build, the task's named agent, on W1. */
export function agentSession(
  id: string,
  status: SessionStatus,
  fields: Partial<BoardWorkItem['sessions'][number]> = {},
): BoardWorkItem['sessions'][number] {
  return {
    id,
    projectId: 'project-1',
    taskId: 'task-1',
    workItemId: 'item-1',
    agentId: 'agent-build',
    agent: 'claude-code',
    agentSessionId: null,
    clearedAt: null,
    mode: null,
    model: null,
    effort: null,
    autoCompact: null,
    status,
    queued: [],
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

/** A column of board `board`, named by its id. */
export function boardColumn(
  id: string,
  category: Column['category'],
  fields: Partial<Column> = {},
): Column {
  return {
    id,
    workflowId: 'board',
    name: id,
    position: 0,
    category,
    color: 'gray',
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}
