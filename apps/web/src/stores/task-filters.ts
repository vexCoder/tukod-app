import {create} from 'zustand';

/** What a task on the board or in the list is, as the Status filter picks it. */
export type CardStatus =
  | 'working'
  | 'waiting'
  | 'paused'
  | 'idle'
  | 'archived'
  | 'cancelled';

/** What the window bar's filters pick. Each empty one leaves every card. */
export interface BoardFilters {
  /** Columns by id: only these columns show. */
  columns: string[];
  types: string[];
  statuses: CardStatus[];
}

export const NO_FILTERS: BoardFilters = {columns: [], types: [], statuses: []};

interface TaskFiltersState {
  /** What is picked in each project, by project id, until the app closes. */
  picked: Record<string, BoardFilters>;
  pick: (projectId: string, filters: BoardFilters) => void;
}

/** The filters picked over each project's tasks: its board and its list share them. */
export const useTaskFilters = create<TaskFiltersState>()(set => ({
  picked: {},
  pick: (projectId, filters) =>
    set(state => ({picked: {...state.picked, [projectId]: filters}})),
}));
