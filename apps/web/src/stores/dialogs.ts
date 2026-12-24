import {create} from 'zustand';

interface DialogsState {
  /** The Add project dialog, opened from the rail or the first launch. */
  addProject: boolean;
  /** The project a New task dialog is open for, or `null`. */
  newTaskFor: string | null;
  /** What its title starts as, as it was typed elsewhere. */
  newTaskTitle: string;
  openAddProject: () => void;
  openNewTask: (projectId: string, title?: string) => void;
  close: () => void;
}

/** The app's dialogs that many places open. One is open at a time. */
export const useDialogs = create<DialogsState>()(set => ({
  addProject: false,
  newTaskFor: null,
  newTaskTitle: '',
  openAddProject: () => set({addProject: true, newTaskFor: null}),
  openNewTask: (projectId, title = '') =>
    set({addProject: false, newTaskFor: projectId, newTaskTitle: title}),
  close: () => set({addProject: false, newTaskFor: null}),
}));
