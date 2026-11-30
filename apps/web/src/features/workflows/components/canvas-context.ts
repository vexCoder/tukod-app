// What a part drawn on the canvas can do beyond what React Flow tells it,
// like a transition's pill picking it.
import {createContext, useContext} from 'react';
import type {Picked} from '../utils/canvas';

export interface CanvasActions {
  pick: (picked: Picked) => void;
}

export const CanvasContext = createContext<CanvasActions | null>(null);

export function useCanvas(): CanvasActions {
  const canvas = useContext(CanvasContext);
  if (!canvas) throw new Error('A canvas part is only inside the canvas.');
  return canvas;
}
