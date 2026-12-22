import {Bot} from 'lucide-react';
import antigravity from '../../assets/agents/antigravity.svg';
import claudeCode from '../../assets/agents/claude-code.svg';
import {cn} from '../../utils/cn';
import {Icon, type IconSize} from '../base/Icon';

/** Each coding agent's own logo, by its id. */
const LOGOS = new Map([
  ['claude-code', claudeCode],
  ['antigravity', antigravity],
]);

export interface AgentLogoProps {
  /** The coding agent's id, like `claude-code`. */
  agent: string | undefined;
  /** 14 unless given. */
  size?: IconSize;
  className?: string;
}

/**
 * A coding agent's own logo, in its own colours, beside its name. One tukod
 * has no logo for is the bot, as any agent is.
 */
export function AgentLogo({agent, size = 14, className}: AgentLogoProps) {
  const logo = agent === undefined ? undefined : LOGOS.get(agent);
  if (logo === undefined) {
    return (
      <Icon icon={Bot} size={size} className={cn('text-muted', className)} />
    );
  }
  return (
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      draggable={false}
      data-agent={agent}
      className={cn('shrink-0', className)}
    />
  );
}
