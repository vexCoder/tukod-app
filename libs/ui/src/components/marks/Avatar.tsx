import {Bot, type LucideIcon, SquareKanban, User} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {AgentLogo} from './AgentLogo';

/**
 * Who wrote something: you, the agent of this chat, the board, or another
 * agent, like a work item's.
 */
export type AvatarKind = 'you' | 'agent' | 'board' | 'other';

const LOOK: Record<AvatarKind, {icon: LucideIcon; fill: string; ink: string}> =
  {
    you: {icon: User, fill: 'bg-accent', ink: 'text-on-accent'},
    agent: {icon: Bot, fill: 'bg-control', ink: 'text-fg-soft'},
    board: {icon: SquareKanban, fill: 'bg-control', ink: 'text-muted'},
    other: {icon: Bot, fill: 'bg-control', ink: 'text-hue-purple'},
  };

export interface AvatarProps {
  kind: AvatarKind;
  /** Who it is, like `You` or `Claude Code`. */
  label: string;
  /** The coding agent it is, like `claude-code`: its logo instead of the bot. */
  agent?: string;
  /** Its agent is thinking: it breathes. */
  thinking?: boolean;
  className?: string;
}

/** A round 26px mark of who wrote something. Only yours is the accent. */
export function Avatar({kind, label, agent, thinking, className}: AvatarProps) {
  const {icon, fill, ink} = LOOK[kind];
  return (
    <span
      role="img"
      aria-label={label}
      data-kind={kind}
      className={cn(
        'inline-flex size-avatar shrink-0 items-center justify-center rounded-full',
        fill,
        ink,
        thinking && 'animate-breathe',
        className,
      )}
    >
      {agent !== undefined && icon === Bot ? (
        <AgentLogo agent={agent} size={16} />
      ) : (
        <Icon icon={icon} />
      )}
    </span>
  );
}
