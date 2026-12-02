// The sidebar's node palette adds a node to the workflow open beside it: the
// open editor says how, and takes it off again when it closes.
import {create} from 'zustand';

interface PaletteState {
  /** Adds a node of this type where the open canvas puts a new one; none while no workflow is open. */
  add: ((type: string) => void) | null;
  setAdd: (add: ((type: string) => void) | null) => void;
}

export const usePalette = create<PaletteState>()(set => ({
  add: null,
  setAdd: add => set({add}),
}));
