import {useReactFlow, useReactFlowStoreApi} from '@xyflow/react';
import {NODE, viewFor} from '../utils/geometry';

/** Fits the canvas to its graph, gliding there over `duration` ms if given. */
export function useFit(): (duration?: number) => Promise<boolean> {
  const {getNodes, setViewport} = useReactFlow();
  const {viewportStore} = useReactFlowStoreApi();
  return (duration = 0) => {
    const {width, height} = viewportStore.getState();
    const nodes = getNodes().map(node => ({
      ...node.position,
      width: node.measured?.width ?? NODE.width,
      height: node.measured?.height ?? NODE.height,
    }));
    return setViewport(viewFor(nodes, {width, height}), {duration});
  };
}
