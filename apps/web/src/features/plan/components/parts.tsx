// The plan's small parts, shared by its sections: a section's head, the way
// to add to it, why something was refused, and a swap in place.
import {cn, DURATION, EASE_OUT, Icon, IconButton, TextAction} from '@tukod/ui';
import {CircleX, Plus} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useState} from 'react';

export interface PlanSectionProps {
  title: string;
  /** Faint after the title, like `1 open · 2 answered`. */
  meta?: string;
  /** Adds one, from the + at the end of its head. */
  onAdd?: () => unknown;
  children: ReactNode;
}

/**
 * A section of the plan: a head with what it holds and a +, then its items.
 * OverviewSection's look, with its + shown only while the section is hovered
 * or focused, as the plan's add actions are.
 */
export function PlanSection({title, meta, onAdd, children}: PlanSectionProps) {
  return (
    <section aria-label={title} className="group/section flex flex-col gap-10">
      <div className="flex items-center gap-8">
        <h2 className="text-body font-semibold text-fg-soft">{title}</h2>
        {meta && <span className="text-small text-faint">{meta}</span>}
        <span className="flex-1" />
        {onAdd && (
          <IconButton
            icon={Plus}
            size={14}
            label={`Add to ${title}`}
            onClick={onAdd}
          />
        )}
      </div>
      {children}
    </section>
  );
}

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
   * What it shows with while hovered or focused: its section, or the
   * milestone it adds to (`group/milestone`).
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
