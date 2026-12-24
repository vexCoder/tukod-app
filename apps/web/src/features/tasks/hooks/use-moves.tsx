// Moving a task to another column, by dragging its card or from its menu:
// the workflow may refuse.
import type {BoardToastValue} from '@tukod/ui';
import {useState} from 'react';
import {type BoardTask, messageOf, type Workflow} from '@/lib/api';
import {useBoardTasks, useMoveTask} from '../api/board';
import {type Refused, refusalWords} from '../utils/board/board';
import {startedEarly} from '../utils/task/links';

/** A move of a task the workflow refused, until it moves again. */
interface Refusal extends Refused {
  /** The column it was in, and snapped back to. */
  columnId: string | null;
}

export interface Moves {
  /** Moves the task to this column. */
  move: (task: BoardTask, to: string) => Promise<void>;
  /** The move of it just refused, until it moves on from where it snapped back to. */
  refusedOf: (task: BoardTask) => Refused | null;
  /** Why its last move failed. */
  errorOf: (task: BoardTask) => string | null;
  /** Drops why its last move failed, as another one starts. */
  forgetError: (taskId: string) => void;
  /** The refusal, or that it started early, to say over the board until it is closed. */
  toast: BoardToastValue | null;
  closeToast: () => void;
}

/** The moves of a project's tasks over its board's columns. */
export function useMoves(projectId: string, board: Workflow): Moves {
  const moveTask = useMoveTask(projectId);
  const {data: tasks} = useBoardTasks(projectId);
  const [refusals, setRefusals] = useState<Record<string, Refusal>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<BoardToastValue | null>(null);

  const forget = <T,>(old: Record<string, T>, id: string) => {
    const {[id]: _gone, ...rest} = old;
    return rest;
  };
  const forgetError = (taskId: string) => setErrors(old => forget(old, taskId));

  return {
    move: async (task, to) => {
      if (task.columnId === to) return;
      forgetError(task.id);
      setRefusals(old => forget(old, task.id));
      const column = board.columns.find(c => c.id === to);
      try {
        const result = await moveTask.mutateAsync({taskId: task.id, to});
        if (!result.moved && result.refusal !== null) {
          const words = refusalWords(
            task.key,
            column?.name ?? to,
            result.refusal,
          );
          const id = `refused-${task.id}-${Date.now()}`;
          setRefusals(old => ({
            ...old,
            [task.id]: {text: words.line, id, columnId: result.columnId},
          }));
          setToast({
            id,
            text: words.toast,
            note: `refused by ${board.workflow.name}`,
          });
        }
        const early = result.moved ? startedEarly(task, column, tasks) : null;
        if (early !== null) {
          setToast({
            id: `early-${task.id}-${Date.now()}`,
            text: early,
            moved: true,
          });
        }
      } catch (error) {
        setErrors(old => ({...old, [task.id]: messageOf(error)}));
      }
    },
    refusedOf: task => {
      const refusal = refusals[task.id];
      return refusal?.columnId === task.columnId ? refusal : null;
    },
    errorOf: task => errors[task.id] ?? null,
    forgetError,
    toast,
    closeToast: () => setToast(null),
  };
}
