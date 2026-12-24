import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

/** The two pages that show a project's tasks, by route. */
export const TASKS_PAGES = {
  list: '/projects/$projectId/list',
  board: '/projects/$projectId/tasks',
} as const;

export type TasksPage = keyof typeof TASKS_PAGES;

/** What of a task's activity shows: all of it, what was said, or what was done. */
export type ActivityView = 'all' | 'comments' | 'work';

interface PlacesState {
  /** The project last open, which the app opens at again. */
  lastProjectId: string | null;
  /** The page last open in each project, by project id, like `/projects/p1/facts`. */
  lastPages: Record<string, string>;
  /** Which of the two pages of its tasks was used last in each project, by project id. */
  tasksPages: Record<string, TasksPage>;
  /** What of every task's activity shows. */
  activityView: ActivityView;
  setActivityView: (view: ActivityView) => void;
  setLastProject: (projectId: string) => void;
  /** The page is open in the project. */
  setLastPage: (projectId: string, page: string) => void;
  setTasksPage: (projectId: string, page: TasksPage) => void;
  /** The project is gone: where it was is forgotten. */
  forgetProject: (projectId: string) => void;
}

/** Where the person was, kept across restarts. */
export const usePlaces = create<PlacesState>()(
  persist(
    set => ({
      lastProjectId: null,
      lastPages: {},
      tasksPages: {},
      activityView: 'all',
      setActivityView: activityView => set({activityView}),
      setLastProject: projectId => set({lastProjectId: projectId}),
      setLastPage: (projectId, page) =>
        set(state =>
          state.lastPages[projectId] === page
            ? state
            : {lastPages: {...state.lastPages, [projectId]: page}},
        ),
      setTasksPage: (projectId, page) =>
        set(state => ({tasksPages: {...state.tasksPages, [projectId]: page}})),
      forgetProject: projectId =>
        set(state => {
          const {[projectId]: _, ...lastPages} = state.lastPages;
          const {[projectId]: _page, ...tasksPages} = state.tasksPages;
          return {
            lastPages,
            tasksPages,
            lastProjectId:
              state.lastProjectId === projectId ? null : state.lastProjectId,
          };
        }),
    }),
    {name: 'tukod.places', storage: createJSONStorage(() => localStorage)},
  ),
);

/** The page of its tasks the project opens at: the one used last, or its board. */
export function tasksPageOf(
  {tasksPages}: Pick<PlacesState, 'tasksPages'>,
  projectId: string,
): TasksPage {
  return tasksPages[projectId] ?? 'board';
}
