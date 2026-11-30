import {useReactFlow, useReactFlowStoreApi} from '@xyflow/react';
import {CARD, viewFor} from '../utils/canvas';

/** Fits the canvas to its workflow, gliding there over `duration` ms if given. */
export function useFit(): (duration?: number) => Promise<boolean> {
  const {getNodes, setViewport} = useReactFlow();
  const {viewportStore} = useReactFlowStoreApi();
  return (duration = 0) => {
    const {width, height} = viewportStore.getState();
    const cards = getNodes().map(node => ({
      ...node.position,
      width: node.measured?.width ?? CARD.width,
      height: node.measured?.height ?? CARD.height,
    }));
    return setViewport(viewFor(cards, {width, height}), {duration});
  };
}
