// The design's motion, for code that animates with motion/react: the same
// durations and curves the Tailwind classes use (styles.css).

/** In seconds, as motion/react takes them. */
export const DURATION = {
  instant: 0.08,
  fast: 0.12,
  base: 0.18,
  slow: 0.26,
} as const;

/** Entering and settling into place. */
export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
/** Leaving, a step quicker than entering. */
export const EASE_IN = [0.4, 0, 1, 1] as const;

/** Drag and drop, and what follows the pointer. */
export const SPRING = {type: 'spring', stiffness: 400, damping: 32} as const;

/** How something glides to a new place or size (FLIP). */
export const GLIDE = {duration: DURATION.base, ease: EASE_OUT} as const;
