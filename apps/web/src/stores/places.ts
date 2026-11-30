import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

interface PlacesState {
  /** The project last open, which the app opens at again. */
  lastProjectId: string | null;
  setLastProject: (projectId: string) => void;
}

/** Where the person was, kept across restarts. */
export const usePlaces = create<PlacesState>()(
  persist(
    set => ({
      lastProjectId: null,
      setLastProject: projectId => set({lastProjectId: projectId}),
    }),
    {name: 'tukod.places', storage: createJSONStorage(() => localStorage)},
  ),
);
