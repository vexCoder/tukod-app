// From React Bits' Border Glow (reactbits.dev, MIT), adapted for tukod: the
// glow runs around the border without the pointer, as a CSS animation of
// `--glow-angle` (styles.css) rather than a React render each frame, or
// glows along the whole border while still. Corners are square.
import type {CSSProperties, ReactNode} from 'react';
import {cn} from '../utils/cn';

/** spin: the glow runs round the border. still: it lies along all of it. */
export type GlowMotion = 'spin' | 'still';

export interface BorderGlowProps {
  children: ReactNode;
  motion: GlowMotion;
  /** The glow's colour as `h s l`, like `42 74 59`. */
  glowColor: string;
  /** The border's colours, brightest first. */
  colors: readonly [string, string, string];
  /** The surface inside the border. */
  backgroundColor: string;
  glowRadius?: number;
  glowIntensity?: number;
  /** How much of the border lights up while spinning, in percent. */
  coneSpread?: number;
  /** How much of the colour soaks in from the border. */
  fillOpacity?: number;
  className?: string;
}

function hsl(glowColor: string): {h: number; s: number; l: number} {
  const match = /([\d.]+)\s*([\d.]+)%?\s*([\d.]+)%?/.exec(glowColor);
  if (!match) return {h: 40, s: 80, l: 80};
  return {
    h: Number(match[1]),
    s: Number(match[2]),
    l: Number(match[3]),
  };
}

function boxShadow(glowColor: string, intensity: number): string {
  const {h, s, l} = hsl(glowColor);
  const base = `${h}deg ${s}% ${l}%`;
  const layers: ReadonlyArray<[number, number, number, boolean]> = [
    [0, 1, 100, true],
    [1, 0, 60, true],
    [3, 0, 50, true],
    [6, 0, 40, true],
    [15, 0, 30, true],
    [25, 2, 20, true],
    [50, 2, 10, true],
    [1, 0, 60, false],
    [3, 0, 50, false],
    [6, 0, 40, false],
    [15, 0, 30, false],
    [25, 2, 20, false],
    [50, 2, 10, false],
  ];
  return layers
    .map(([blur, spread, alpha, inset]) => {
      const a = Math.min(alpha * intensity, 100);
      return `${inset ? 'inset ' : ''}0px 0px ${blur}px ${spread}px hsl(${base} / ${a}%)`;
    })
    .join(', ');
}

const POSITIONS = [
  '80% 55%',
  '69% 34%',
  '8% 6%',
  '41% 38%',
  '86% 85%',
  '82% 18%',
  '51% 4%',
];
const COLOR_OF = [0, 1, 2, 0, 1, 2, 1] as const;

function mesh(colors: readonly [string, string, string]): string[] {
  return [
    ...POSITIONS.map(
      (at, i) =>
        `radial-gradient(at ${at}, ${colors[COLOR_OF[i] ?? 0]} 0px, transparent 50%)`,
    ),
    `linear-gradient(${colors[0]} 0 100%)`,
  ];
}

/** A border that glows round a card, while its agent works or once it failed. */
export function BorderGlow({
  children,
  motion,
  glowColor,
  colors,
  backgroundColor,
  glowRadius = 24,
  glowIntensity = 0.8,
  coneSpread = 25,
  fillOpacity = 0.35,
  className,
}: BorderGlowProps) {
  const spin = motion === 'spin';
  const gradients = mesh(colors);
  const cone = spin
    ? `conic-gradient(from var(--glow-angle) at center, black ${coneSpread}%, transparent ${coneSpread + 15}%, transparent ${100 - coneSpread - 15}%, black ${100 - coneSpread}%)`
    : 'linear-gradient(black, black)';
  const glowCone = spin
    ? 'conic-gradient(from var(--glow-angle) at center, black 2.5%, transparent 10%, transparent 90%, black 97.5%)'
    : 'linear-gradient(black, black)';
  return (
    <div
      data-glow={motion}
      className={cn(
        // One column that can shrink, so long words never push it past its parent.
        'relative isolate grid grid-cols-[minmax(0,1fr)] border border-transparent',
        spin && 'animate-glow-spin motion-reduce:animate-none',
        className,
      )}
      style={{background: backgroundColor}}
    >
      <div
        aria-hidden
        className="absolute -inset-px -z-1"
        style={{
          border: '1px solid transparent',
          background: [
            `linear-gradient(${backgroundColor} 0 100%) padding-box`,
            ...gradients.map(g => `${g} border-box`),
          ].join(', '),
          maskImage: cone,
          WebkitMaskImage: cone,
        }}
      />
      <div
        aria-hidden
        className="absolute -inset-px -z-1"
        style={
          {
            border: '1px solid transparent',
            background: gradients.map(g => `${g} padding-box`).join(', '),
            maskImage: `radial-gradient(ellipse at 50% 50%, transparent 55%, black 100%), ${cone}`,
            WebkitMaskImage: `radial-gradient(ellipse at 50% 50%, transparent 55%, black 100%), ${cone}`,
            maskComposite: 'intersect',
            WebkitMaskComposite: 'source-in',
            opacity: fillOpacity,
            mixBlendMode: 'soft-light',
          } as CSSProperties
        }
      />
      <span
        aria-hidden
        className="pointer-events-none absolute z-1"
        style={
          {
            inset: `${-glowRadius}px`,
            maskImage: glowCone,
            WebkitMaskImage: glowCone,
            mixBlendMode: 'plus-lighter',
          } as CSSProperties
        }
      >
        <span
          data-glow-shadow
          className="absolute"
          style={{
            inset: `${glowRadius}px`,
            boxShadow: boxShadow(
              glowColor,
              spin ? glowIntensity : glowIntensity / 2,
            ),
          }}
        />
      </span>
      <div className="relative z-1 flex min-w-0 flex-col">{children}</div>
    </div>
  );
}
