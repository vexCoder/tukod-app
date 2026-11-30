import {DURATION, ZoomBar} from '@tukod/ui';
import {useReactFlow, useViewport} from '@xyflow/react';
import {useFit} from '../hooks/use-fit';

const ms = (seconds: number) => seconds * 1000;

/** The canvas's zoom bar, at its corner: out and in glide (base), and fit glides there (slow). */
export function CanvasZoom() {
  const {zoomIn, zoomOut} = useReactFlow();
  const {zoom} = useViewport();
  const fit = useFit();
  return (
    <ZoomBar
      zoom={zoom}
      onZoomOut={() => zoomOut({duration: ms(DURATION.base)})}
      onZoomIn={() => zoomIn({duration: ms(DURATION.base)})}
      onFit={() => fit(ms(DURATION.slow))}
    />
  );
}
