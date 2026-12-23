import type {LucideIcon} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import ShinyText from '../../bits/ShinyText';
import {GLIDE} from '../../utils/motion';
import {useRoleColor} from '../../utils/theme';
import {Icon} from '../base/Icon';

/**
 * failed: something failed, in red. needs-you: it waits on you, in orange.
 * working: what an agent is doing now, in faint italics. quiet: what happened last.
 */
export type EventTone = 'failed' | 'needs-you' | 'working' | 'quiet';

const TONE: Record<EventTone, {mark: string; text: string}> = {
  failed: {mark: 'text-failed', text: 'text-failed/80'},
  'needs-you': {mark: 'text-needs-you', text: 'text-needs-you/80'},
  working: {mark: 'text-faint', text: 'text-faint italic'},
  quiet: {mark: 'text-faint', text: 'text-faint'},
};

export interface EventLineProps {
  tone: EventTone;
  icon?: LucideIcon;
  /** Its icon turns, as while a folder is deleted. */
  spins?: boolean;
  /** Whose it is, like `W1` or `Q2`, in mono before it. */
  of?: string;
  children: ReactNode;
  /** A command or a path after it, in mono, like `pnpm db:migrate`. */
  code?: string;
  /** Which event it is. When it changes, the new one rolls in over the old. */
  id?: string;
  className?: string;
}

/**
 * One line saying what matters most about a row or card: what failed, then
 * what needs you, then the latest activity.
 */
export function EventLine({
  tone,
  icon,
  spins = false,
  of,
  children,
  code,
  id,
  className,
}: EventLineProps) {
  const faint = useRoleColor('faint');
  const fgSoft = useRoleColor('fg-soft');
  const {mark, text} = TONE[tone];
  const which =
    id ??
    [tone, of, code, typeof children === 'string' ? children : ''].join('|');
  return (
    <span
      data-tone={tone}
      className={cn(
        'relative flex min-w-0 overflow-hidden text-small',
        className,
      )}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={which}
          initial={{y: 10, opacity: 0}}
          animate={{y: 0, opacity: 1}}
          exit={{y: -10, opacity: 0}}
          transition={GLIDE}
          className="flex min-w-0 items-center gap-6"
        >
          {icon && (
            <Icon
              icon={icon}
              size={12}
              className={cn(
                mark,
                spins && 'animate-spin-slow',
                tone === 'needs-you' && 'motion-safe:animate-pulse-once',
              )}
            />
          )}
          {of && <span className={cn('shrink-0 font-mono', mark)}>{of}</span>}
          <span className={cn('truncate', text)}>
            {/* React Bits' Shiny Text, while its agent works. */}
            {tone === 'working' && typeof children === 'string' ? (
              <ShinyText color={faint} shineColor={fgSoft} speed={2.5}>
                {children}
              </ShinyText>
            ) : (
              children
            )}
          </span>
          {code && (
            <span className={cn('truncate font-mono', mark)}>{code}</span>
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
