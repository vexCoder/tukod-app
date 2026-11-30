// After React Bits' Dot Grid (reactbits.dev), without GSAP: a faint grid of
// dots behind a canvas, and the dots near the pointer brighten a little.
import {useEffect, useRef} from 'react';
import {cn} from '../utils/cn';

export interface DotGridProps {
  /** Between dots, in pixels. */
  gap?: number;
  /** A dot's size, in pixels. */
  size?: number;
  /** How far from the pointer dots brighten, in pixels. */
  reach?: number;
  /** Text colour classes: the dots, and the dots by the pointer. */
  tone?: string;
  activeTone?: string;
  /**
   * Where the grid's first dot sits and how big it is drawn, for a canvas
   * that pans and zooms, like a flow's viewport: its dots move with it.
   */
  view?: {x: number; y: number; zoom: number};
  className?: string;
}

/** Fills its parent, which needs `position: relative`; it never takes the pointer. */
export default function DotGrid({
  gap = 20,
  size = 1.5,
  reach = 110,
  tone = 'text-guide',
  activeTone = 'text-muted',
  view,
  className,
}: DotGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef<HTMLSpanElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const redrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const parent = canvas?.parentElement;
    if (!canvas || !context || !parent) return;
    let pointer: {x: number; y: number} | null = null;
    let frame: number | null = null;

    const mix = (a: number[], b: number[], t: number) =>
      a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t));
    const rgbOf = (color: string) =>
      (color.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);

    const draw = () => {
      frame = null;
      const box = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(box.width * ratio)) {
        canvas.width = Math.round(box.width * ratio);
        canvas.height = Math.round(box.height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, box.width, box.height);
      const base = rgbOf(getComputedStyle(canvas).color);
      const active = rgbOf(
        activeRef.current ? getComputedStyle(activeRef.current).color : '',
      );
      const {x: left = 0, y: top = 0, zoom = 1} = viewRef.current ?? {};
      // Zoomed far out, every other dot is left out, and again, so they
      // never crowd closer than 6px: as many as the eye tells apart.
      let step = gap * zoom;
      while (step < 6) step *= 2;
      const first = (at: number) =>
        (((at % step) + step) % step) + (viewRef.current ? 0 : step / 2);
      for (let y = first(top); y < box.height; y += step) {
        for (let x = first(left); x < box.width; x += step) {
          const near = pointer
            ? Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / reach)
            : 0;
          context.fillStyle = `rgb(${mix(base, active, near).join(',')})`;
          context.fillRect(x - size / 2, y - size / 2, size, size);
        }
      }
    };
    const redraw = () => {
      if (frame === null) frame = requestAnimationFrame(draw);
    };
    redrawRef.current = redraw;
    const onMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer = {x: event.clientX - box.left, y: event.clientY - box.top};
      redraw();
    };
    const onLeave = () => {
      pointer = null;
      redraw();
    };

    const resize = new ResizeObserver(redraw);
    resize.observe(parent);
    parent.addEventListener('pointermove', onMove);
    parent.addEventListener('pointerleave', onLeave);
    draw();
    return () => {
      resize.disconnect();
      parent.removeEventListener('pointermove', onMove);
      parent.removeEventListener('pointerleave', onLeave);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [gap, size, reach]);

  // A pan or a zoom draws the dots where they now are.
  useEffect(() => {
    redrawRef.current();
  }, [view?.x, view?.y, view?.zoom]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden
        data-dot-grid
        className={cn(
          'pointer-events-none absolute inset-0 size-full',
          tone,
          className,
        )}
      />
      <span ref={activeRef} aria-hidden className={cn('hidden', activeTone)} />
    </>
  );
}
