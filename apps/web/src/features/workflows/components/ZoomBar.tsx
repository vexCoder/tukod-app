import {DURATION, IconButton} from '@tukod/ui';
import {useReactFlow, useViewport} from '@xyflow/react';
import {Maximize, Minus, Plus} from 'lucide-react';
import {useFit} from '../hooks/use-fit';

const BUTTON = 'h-26 w-34 hover:bg-hover';

const ms = (seconds: number) => seconds * 1000;

/** The canvas's zoom, floating at its corner: out, how far, in, and fit. */
export function ZoomBar() {
  const {zoomIn, zoomOut} = useReactFlow();
  const {zoom} = useViewport();
  const fit = useFit();
  return (
    <div
      role="toolbar"
      aria-label="Zoom"
      className="flex items-center gap-2 border border-edge bg-raised p-4 shadow-dialog"
    >
      <IconButton
        icon={Minus}
        size={14}
        label="Zoom out"
        onClick={() => zoomOut({duration: ms(DURATION.base)})}
        className={BUTTON}
      />
      <span className="w-32 text-center font-mono text-small text-muted">
        {Math.round(zoom * 100)}%
      </span>
      <IconButton
        icon={Plus}
        size={14}
        label="Zoom in"
        onClick={() => zoomIn({duration: ms(DURATION.base)})}
        className={BUTTON}
      />
      <span aria-hidden className="h-16 w-1 bg-chip" />
      {/* Fit glides there. */}
      <IconButton
        icon={Maximize}
        size={14}
        label="Fit"
        onClick={() => fit(ms(DURATION.slow))}
        className={BUTTON}
      />
    </div>
  );
}
