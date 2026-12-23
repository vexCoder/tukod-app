import {create} from 'zustand';

interface TaskEditorState {
  /** The task whose page is to open its head's editor, once it shows. */
  taskId: string | null;
  /** Asks the task's page to open its head's editor. */
  edit: (taskId: string) => void;
  /** The editor opened: nothing more is asked. */
  done: () => void;
}

/** Edit task, from its card's or its row's menu, for its page to open its head's editor. */
export const useTaskEditor = create<TaskEditorState>()(set => ({
  taskId: null,
  edit: taskId => set({taskId}),
  done: () => set({taskId: null}),
}));
