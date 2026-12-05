// After React Bits' Click Spark (reactbits.dev): small square sparks fly
// out from where its parent is pressed, and fade as they go. Drawn on a
// canvas over the parent, a little past its edges; it never takes a click.
import {useEffect, useRef} from 'react';
import {cn} from '../utils/cn';
import {prefersReducedMotion} from '../utils/motion';

interface Spark {
  x: number;
  y: number;
  angle: number;
  start: number;
}

export interface ClickSparkProps {
  /** A text colour class for the sparks, like `text-accent-ink`. */
  tone?: string;
  /** How long each spark is, at the start. */
  size?: number;
  /** How far they fly. */
  radius?: number;
  count?: number;
  /** In milliseconds. */
  duration?: number;
  /** How far past the parent's edges they can fly. */
  reach?: number;
  className?: string;
}

/** Put it inside what is pressed; that element needs `position: relative`. */
export default function ClickSpark({
  tone = 'text-accent-ink',
  size = 6,
  radius = 18,
  count = 8,
  duration = 400,
  reach = 24,
  className,
}: ClickSparkProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const context = canvas?.getContext('2d');
    if (!canvas || !parent || !context) return;
    const sparks: Spark[] = [];
    let frame: number | null = null;

    const draw = (now: number) => {
      const ratio = window.devicePixelRatio || 1;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.strokeStyle = getComputedStyle(canvas).color;
      context.lineWidth = 2;
      context.lineCap = 'square';
      for (let at = sparks.length - 1; at >= 0; at -= 1) {
        const spark = sparks[at]!;
        const t = (now - spark.start) / duration;
        if (t >= 1) {
          sparks.splice(at, 1);
          continue;
        }
        const eased = t * (2 - t);
        const distance = eased * radius;
        const length = size * (1 - eased);
        const cos = Math.cos(spark.angle);
        const sin = Math.sin(spark.angle);
        context.beginPath();
        context.moveTo(spark.x + distance * cos, spark.y + distance * sin);
        context.lineTo(
          spark.x + (distance + length) * cos,
          spark.y + (distance + length) * sin,
        );
        context.stroke();
      }
      frame = sparks.length > 0 ? requestAnimationFrame(draw) : null;
    };

    const onPress = (event: PointerEvent) => {
      if (prefersReducedMotion()) return;
      const box = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(box.width * ratio);
      canvas.height = Math.round(box.height * ratio);
      // A key press lands in the middle.
      const x =
        event.clientX || event.clientY
          ? event.clientX - box.left
          : box.width / 2;
      const y =
        event.clientX || event.clientY
          ? event.clientY - box.top
          : box.height / 2;
      const start = performance.now();
      for (let n = 0; n < count; n += 1) {
        sparks.push({x, y, angle: (2 * Math.PI * n) / count, start});
      }
      if (frame === null) frame = requestAnimationFrame(draw);
    };

    parent.addEventListener('pointerdown', onPress);
    return () => {
      parent.removeEventListener('pointerdown', onPress);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [size, radius, count, duration]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-click-spark
      style={{inset: -reach}}
      className={cn('pointer-events-none absolute', tone, className)}
    />
  );
}
