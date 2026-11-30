// The plan's small parts, shared by its sections: the way to add to a
// section, why something was refused, and a swap in place. A section itself
// is an OverviewSection, its + shown only while it is hovered.
import {cn, DURATION, EASE_OUT, Icon, TextAction} from '@tukod/ui';
import {CircleX} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useState} from 'react';
import {useReadOnly} from '../../hooks/read-only';

// Whole class names, so Tailwind finds them.
const REVEAL = {
  section:
    'opacity-0 transition-opacity duration-120 group-focus-within/section:opacity-100 group-hover/section:opacity-100',
  milestone:
    'opacity-0 transition-opacity duration-120 group-focus-within/milestone:opacity-100 group-hover/milestone:opacity-100',
};

export interface AddActionProps {
  children: string;
  onClick: () => unknown;
  /**
   * What it shows with while hovered or focused: its section (an
   * OverviewSection's `group/section`), or the milestone it adds to
   * (`group/milestone`).
   */
  within?: keyof typeof REVEAL;
  /** Shown at all times, as in an empty section. */
  always?: boolean;
  className?: string;
}

/** Adds to a section or a milestone, like `Add goal`, showing while it is hovered. */
export function AddAction({
  children,
  onClick,
  within = 'section',
  always,
  className,
}: AddActionProps) {
  if (useReadOnly()) return null;
  return (
    <div className={cn('flex', !always && REVEAL[within], className)}>
      <TextAction kind="add" onClick={onClick}>
        {children}
      </TextAction>
    </div>
  );
}

/** Why something was refused, in red, under what was refused. */
export function Refusal({children}: {children: string}) {
  return (
    <p
      role="alert"
      className="flex items-center gap-6 text-small text-failed transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1"
    >
      <Icon icon={CircleX} size={12} />
      {children}
    </p>
  );
}

export interface InPlaceProps {
  /** What is shown, like `reading` or `editing`: when it changes, the new one fades in. */
  state: string;
  children: ReactNode;
  className?: string;
}

/**
 * Something that turns into its editor and back where it is: the new one
 * fades in (base) while the list around it glides to its size. Nothing
 * fades on first show.
 */
export function InPlace({state, children, className}: InPlaceProps) {
  const [last, setLast] = useState(state);
  const [changed, setChanged] = useState(false);
  if (state !== last) {
    setLast(state);
    setChanged(true);
  }
  return (
    <motion.div
      key={state}
      initial={changed ? {opacity: 0} : false}
      animate={{opacity: 1}}
      transition={{duration: DURATION.base, ease: EASE_OUT}}
      className={cn('flex flex-col gap-6', className)}
    >
      {children}
    </motion.div>
  );
}
