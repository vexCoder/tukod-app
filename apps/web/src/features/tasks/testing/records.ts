// Records as the API sends them, for the tasks feature's unit tests: a task
// on its board, a work item, one of its named agents' sessions, and a column.
// Each is what the backend would send with nothing set, changed as asked.
import type {
  BoardTask,
  Column,
  Question,
  SessionStatus,
  WorkItem,
} from '@/lib/api';

const at = new Date('2026-11-30T14:04:00');

/** W`number` of task-1, to do, with nothing on it yet. */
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
    status: 'todo',
    request: null,
    milestoneId: null,
    goalIds: [],
    labelIds: [],
    outcome: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

/** TUK-`number` on its board, in no column: no work items, no agents, nothing waiting. */
export function boardTask(
  number: number,
  fields: Partial<BoardTask> = {},
): BoardTask {
  return {
    id: `task-${number}`,
    projectId: 'project-1',
    number,
    key: `TUK-${number}`,
    title: `TUK-${number}`,
    overview: '',
    scope: [],
    leftOut: '',
    type: 'feat',
    status: 'planning',
    columnId: null,
    cancelledAt: null,
    archivedAt: null,
    cleaning: null,
    worktreePath: `W:\\worktrees\\TUK\\TUK-${number}`,
    fromBranch: 'dev',
    lastAgentId: null,
    sendCounts: {},
    heldSends: [],
    envId: null,
    envBy: null,
    filePicks: [],
    workItems: [],
    tests: {passed: 0, total: 0},
    sessions: [],
    attention: null,
    state: 'idle',
    agents: [],
    needs: [],
    createdAt: at,
    updatedAt: at,
    ...fields,
  };
}

/** Build on the task, running. */
export function taskAgent(
  fields: Partial<BoardTask['agents'][number]> = {},
): BoardTask['agents'][number] {
  return {
    id: 'agent-build',
    name: 'Build',
    agent: 'claude-code',
    sessionId: 's-build',
    running: true,
    why: null,
    message: null,
    question: null,
    at,
    canContinue: false,
    ...fields,
  };
}

/** A session of Build, the board's named agent, on task-1. */
export function agentSession(
  id: string,
  status: SessionStatus,
  fields: Partial<BoardTask['sessions'][number]> = {},
): BoardTask['sessions'][number] {
  return {
    id,
    projectId: 'project-1',
    taskId: 'task-1',
    story: false,
    agentId: 'agent-build',
    agent: 'claude-code',
    agentSessionId: null,
    clearedAt: null,
    mode: null,
    model: null,
    effort: null,
    autoCompact: null,
    told: null,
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

/** A question on task-1, open and asked by the person, unless it says otherwise. */
export function question(fields: Partial<Question> & Pick<Question, 'number'>) {
  return {
    id: `q${fields.number}`,
    taskId: 'task-1',
    text: `Question ${fields.number}`,
    options: [],
    multiple: false,
    chosenOptions: [],
    customAnswer: null,
    answeredAt: null,
    skippedAt: null,
    toldAnswer: null,
    workItemId: null,
    sessionId: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  } satisfies Question;
}
