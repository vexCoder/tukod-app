import type {WorkflowShape} from '@tukod/infra-db';

/** How far apart the default's nodes sit on the canvas. */
/** The room between nodes on the canvas: one column to the next, one row to the next. */
export const COL = 260;
export const ROW = 140;

/**
 * The workflow tukod starts with, and the smallest one that works: To do,
 * In progress, Done. Start moves the work items into In progress, where
 * Build does them; when Build is done, they move to Done, and Build hands
 * its changes over the way the project's rules say. A comment goes to
 * Build. It never asks the person anything: they move work items by
 * dragging, and approve the task at the end.
 */
export const DEFAULT_WORKFLOW: WorkflowShape = {
  columns: [
    {ref: 'todo', name: 'To do', category: 'unstarted', color: 'gray'},
    {ref: 'doing', name: 'In progress', category: 'started', color: 'amber'},
    {ref: 'done', name: 'Done', category: 'done', color: 'green'},
  ],
  agents: [
    {
      ref: 'build',
      name: 'Build',
      agent: 'claude-code',
      mode: 'auto',
      model: null,
      effort: null,
      scope: 'item',
      instructions:
        "You build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.",
      autoCompact: null,
    },
  ],
  nodes: [
    {
      ref: 'start',
      kind: 'event',
      type: 'start',
      config: {columnId: 'todo'},
      x: 0,
      y: 0,
    },
    {
      ref: 'start-move',
      kind: 'action',
      type: 'move',
      config: {
        columnId: 'doing',
        target: 'this',
        fromColumnId: null,
        number: null,
      },
      x: COL,
      y: 0,
    },
    {
      ref: 'moved',
      kind: 'event',
      type: 'item_moved',
      config: {},
      x: 0,
      y: ROW,
    },
    {
      ref: 'into-doing',
      kind: 'condition',
      type: 'column_is',
      config: {columnId: 'doing', which: 'to'},
      x: COL,
      y: ROW,
    },
    {
      ref: 'do-it',
      kind: 'action',
      type: 'send',
      config: {
        agentId: 'build',
        text: '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}, "{item.title}": make the change in your folder, send it to the combined folder, run the tests there and fix what fails until they pass, and mark each of its test cases with set_test_result. End your turn once it is done.',
      },
      x: COL * 2,
      y: ROW,
    },
    {
      ref: 'finished',
      kind: 'event',
      type: 'session_finished',
      config: {agentId: null},
      x: 0,
      y: ROW * 2,
    },
    {
      ref: 'in-doing',
      kind: 'condition',
      type: 'column_is',
      config: {columnId: 'doing', which: 'in'},
      x: COL,
      y: ROW * 2,
    },
    {
      ref: 'to-done',
      kind: 'action',
      type: 'move',
      config: {
        columnId: 'done',
        target: 'this',
        fromColumnId: null,
        number: null,
      },
      x: COL * 2,
      y: ROW * 2,
    },
    {
      ref: 'moved-done',
      kind: 'event',
      type: 'item_moved',
      config: {},
      x: 0,
      y: ROW * 3,
    },
    {
      ref: 'into-done',
      kind: 'condition',
      type: 'column_is',
      config: {columnId: 'done', which: 'to'},
      x: COL,
      y: ROW * 3,
    },
    {
      ref: 'hand-over',
      kind: 'action',
      type: 'send',
      config: {
        agentId: 'build',
        text: "W{item.number} is done. Hand over its changes the way the project's rules say. If they don't say how, leave them in the combined folder: the person takes them from there.",
      },
      x: COL * 2,
      y: ROW * 3,
    },
    {
      ref: 'commented',
      kind: 'event',
      type: 'comment_added',
      config: {},
      x: 0,
      y: ROW * 4,
    },
    {
      ref: 'pass-comment',
      kind: 'action',
      type: 'send',
      config: {
        agentId: 'build',
        text: 'The person commented on W{item.number}: {comment}',
      },
      x: COL,
      y: ROW * 4,
    },
    {
      ref: 'end',
      kind: 'event',
      type: 'end',
      config: {},
      x: 0,
      y: ROW * 5,
    },
  ],
  wires: [
    {from: 'start', port: 'out', to: 'start-move'},
    {from: 'moved', port: 'out', to: 'into-doing'},
    {from: 'into-doing', port: 'true', to: 'do-it'},
    {from: 'finished', port: 'out', to: 'in-doing'},
    {from: 'in-doing', port: 'true', to: 'to-done'},
    {from: 'moved-done', port: 'out', to: 'into-done'},
    {from: 'into-done', port: 'true', to: 'hand-over'},
    {from: 'commented', port: 'out', to: 'pass-comment'},
  ],
};
