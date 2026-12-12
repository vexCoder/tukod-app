import {Link} from '@tanstack/react-router';
import {Count, cn, GLIDE, Icon, Sidebar} from '@tukod/ui';
import {Bot, Folder, Info, type LucideIcon, Palette} from 'lucide-react';
import {motion} from 'motion/react';
import type {ReactNode} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {PAGES, type SettingsPage} from '../utils/pages';

/**
 * Settings' own sidebar (handover §8, The sidebar): its pages under Coding
 * and App. Agents counts the coding agents, with an orange mark while one
 * isn't signed in.
 */
export function SettingsSidebar({page}: {page: SettingsPage}) {
  const {agents, checking} = useCodingAgents();
  const signedOut = agents.some(agent => agent.status === 'login');
  const item = (to: SettingsPage, icon: LucideIcon, after?: ReactNode) => (
    <NavItem to={to} icon={icon} open={page === to}>
      {after}
    </NavItem>
  );
  return (
    <Sidebar title="Settings">
      <SectionHead className="pt-2">Coding</SectionHead>
      {item(
        'agents',
        Bot,
        <>
          {!checking && (
            <Count value={agents.length} className="text-small text-faint" />
          )}
          {signedOut && (
            <span
              role="img"
              aria-label="An agent isn't signed in"
              className="size-6 bg-needs-you"
            />
          )}
        </>,
      )}
      {item('folders', Folder)}
      <SectionHead className="pt-14">App</SectionHead>
      {item('appearance', Palette)}
      {item('about', Info)}
    </Sidebar>
  );
}

/** A section's head: no chevron, as Settings' sections don't close. */
function SectionHead({
  className,
  children,
}: {
  className: string;
  children: string;
}) {
  return (
    <h2
      className={cn(
        'px-20 pb-4 text-small font-semibold text-faint',
        className,
      )}
    >
      {children}
    </h2>
  );
}

/** A page in the sidebar, 28 high, in the sidebar's nav look. */
function NavItem({
  to,
  icon,
  open,
  children,
}: {
  to: SettingsPage;
  icon: LucideIcon;
  open: boolean;
  children?: ReactNode;
}) {
  return (
    <Link
      to="/settings"
      search={to === 'agents' ? {} : {page: to}}
      // Only its own page lights it: Agents' link has no page at all.
      activeOptions={{exact: true}}
      aria-current={open ? 'page' : undefined}
      className={cn(
        'relative isolate flex h-sidebar-item w-full min-w-0 cursor-default items-center gap-10 px-20 text-body transition-colors duration-120 outline-none hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink',
        open ? 'text-fg' : 'text-fg-soft',
      )}
    >
      {open && (
        <motion.span
          layoutId="settings-open"
          transition={GLIDE}
          aria-hidden
          className="absolute inset-0 -z-1 bg-hover"
        />
      )}
      <Icon icon={icon} size={16} className={open ? 'text-fg' : 'text-muted'} />
      <span className="flex-1 truncate">{PAGES[to].title}</span>
      {children}
    </Link>
  );
}
