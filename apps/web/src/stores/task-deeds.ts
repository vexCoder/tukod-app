import {create} from 'zustand';
import type {BoardTask} from '@/lib/api';

/** What can be done to a task from anywhere, by the command palette. */
export type TaskDeed =
  | {kind: 'move'; to: string}
  | {kind: 'stop' | 'continue'; agentId: string}
  | {kind: 'cancel' | 'restore' | 'archive' | 'delete'};

interface TaskDeedsState {
  /** What was asked for and isn't being done yet, and of which task. */
  asked: {task: BoardTask; deed: TaskDeed} | null;
  ask: (task: BoardTask, deed: TaskDeed) => void;
  /** It is being done: nothing more is asked. */
  taken: () => void;
}

/** What the command palette asks to be done to a task, whatever page shows. */
export const useTaskDeeds = create<TaskDeedsState>()(set => ({
  asked: null,
  ask: (task, deed) => set({asked: {task, deed}}),
  taken: () => set({asked: null}),
}));
