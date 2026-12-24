// The plan's small parts, shared by its sections: a section, the way to add
// to it, why something was refused, and a swap in place.
import {cn, DURATION, EASE_OUT, Icon, TextAction} from '@tukod/ui';
import {CircleX} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useState} from 'react';
import {useReadOnly} from '../../hooks/read-only';

/** One of the plan's parts, under its tab. */
export function PlanSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="group/section flex flex-col">
      {children}
    </section>
  );
}

/** What an empty part of the plan says. */
export function NothingYet({children}: {children: string}) {
  return <p className="py-4 text-body text-faint">{children}</p>;
}

export interface AddActionProps {
  children: string;
  onClick: () => unknown;
}

/** Adds to a section, like `Add goal`. */
export function AddAction({children, onClick}: AddActionProps) {
  return (
    <TextAction kind="add" onClick={onClick}>
      {children}
    </TextAction>
  );
}

/**
 * The ways to add to a section, under what it holds: always there while it
 * is empty; after that, only while the section is hovered or focused, in the
 * room under it, so nothing is left blank.
 */
export function AddActions({
  always = false,
  children,
}: {
  always?: boolean;
  children: ReactNode;
}) {
  if (useReadOnly()) return null;
  return (
    <div
      className={cn(
        'flex h-28 items-center gap-20',
        !always &&
          '-mb-28 opacity-0 transition-opacity duration-120 group-focus-within/section:opacity-100 group-hover/section:opacity-100',
      )}
    >
      {children}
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
