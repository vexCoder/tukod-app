import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

interface PlacesState {
  /** The project last open, which the app opens at again. */
  lastProjectId: string | null;
  /** The page last open in each project, by project id, like `/projects/p1/facts`. */
  lastPages: Record<string, string>;
  setLastProject: (projectId: string) => void;
  /** The page is open in the project. */
  setLastPage: (projectId: string, page: string) => void;
  /** The project is gone: where it was is forgotten. */
  forgetProject: (projectId: string) => void;
}

/** Where the person was, kept across restarts. */
export const usePlaces = create<PlacesState>()(
  persist(
    set => ({
      lastProjectId: null,
      lastPages: {},
      setLastProject: projectId => set({lastProjectId: projectId}),
      setLastPage: (projectId, page) =>
        set(state =>
          state.lastPages[projectId] === page
            ? state
            : {lastPages: {...state.lastPages, [projectId]: page}},
        ),
      forgetProject: projectId =>
        set(state => {
          const {[projectId]: _, ...lastPages} = state.lastPages;
          return {
            lastPages,
            lastProjectId:
              state.lastProjectId === projectId ? null : state.lastProjectId,
          };
        }),
    }),
    {name: 'tukod.places', storage: createJSONStorage(() => localStorage)},
  ),
);
