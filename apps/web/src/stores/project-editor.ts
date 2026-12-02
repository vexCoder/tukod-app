import {create} from 'zustand';

interface ProjectEditorState {
  /** The project whose Overview is to open its head's editor, once it shows. */
  projectId: string | null;
  /** Asks the project's Overview to open its head's editor. */
  edit: (projectId: string) => void;
  /** The editor opened: nothing more is asked. */
  done: () => void;
}

/**
 * Edit project, from the project's menu on the rail or the Overview, for
 * the Overview's head to open its editor.
 */
export const useProjectEditor = create<ProjectEditorState>()(set => ({
  projectId: null,
  edit: projectId => set({projectId}),
  done: () => set({projectId: null}),
}));
