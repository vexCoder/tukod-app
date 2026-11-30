// Whether the task shown can only be read, as a cancelled task's plan and
// board can: nothing on them is added, edited, moved, started or answered.
import {createContext, useContext} from 'react';

/** Set to true around a cancelled task's plan or board. */
export const ReadOnly = createContext(false);

/** The task shown can only be read. */
export function useReadOnly(): boolean {
  return useContext(ReadOnly);
}
