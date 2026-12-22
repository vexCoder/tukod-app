import {Checking} from './Checking';
import {AgentLogo, Icon, IconButton, MoreMenu, TextAction} from '@tukod/ui';
import {CircleX, LogOut, Pencil, RefreshCw} from 'lucide-react';
import {useState} from 'react';
import {useCodingAgents, useReadAgentsAgain} from '@/api/coding-agents';
import {useNow} from '@/hooks/use-now';
import {type CodingAgent, messageOf} from '@/lib/api';
import {ageOf} from '@/utils/age';
import {offersLogOut, useAgentLogout} from '../hooks/use-log-out';
import {cliOf, defaultsLine} from '../utils/agents';
import {SignInState} from './AgentMarks';
import {AgentDefaults} from './AgentDefaults';
import {AgentProblem} from './AgentProblem';

/**
 * Settings' Agents page (handover §8, look B): one row per coding agent,
 * with its defaults in a line and whether it can run. A row opens in place,
 * one at a time, to change its defaults, or to say why it can't run.
 */
export function AgentsPage() {
  const {agents, checking} = useCodingAgents();
  const [open, setOpen] = useState<string | null>(null);
  const logout = useAgentLogout();
  return (
    <div
      role="list"
      aria-label="Coding agents"
      className="flex flex-col pt-6 pb-20"
    >
      {checking && <Checking />}
      {agents.map(agent => (
        <div role="listitem" key={agent.id}>
          {open === agent.id ? (
            <OpenAgent
              agent={agent}
              onClose={() => setOpen(null)}
              onLogOut={() => logout.ask(agent)}
            />
          ) : (
            <AgentRow
              agent={agent}
              onOpen={() => setOpen(agent.id)}
              onLogOut={() => logout.ask(agent)}
            />
          )}
        </div>
      ))}
      {logout.dialog}
    </div>
  );
}

/** A coding agent, closed: its logo, name, defaults, and whether it can run. */
function AgentRow({
  agent,
  onOpen,
  onLogOut,
}: {
  agent: CodingAgent;
  onOpen: () => void;
  onLogOut: () => void;
}) {
  const readAgain = useReadAgentsAgain();
  return (
    <div className="group relative flex h-row items-center gap-12 px-20 transition-colors duration-120 hover:bg-hover">
      <AgentLogo agent={agent.id} size={16} />
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={false}
        className="w-150 shrink-0 cursor-default truncate text-left text-body text-fg outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:-outline-offset-1 focus-visible:after:outline-accent-ink"
      >
        {agent.name}
      </button>
      <span className="min-w-0 flex-1 truncate text-small text-faint">
        {defaultsLine(agent)}
      </span>
      <SignInState status={agent.status} className="w-110 justify-end" />
      <span className="invisible relative flex opacity-0 transition-[opacity,visibility] duration-120 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 has-data-open:visible has-data-open:opacity-100">
        <MoreMenu
          label={`${agent.name}'s actions`}
          actions={[
            {label: 'Edit defaults', icon: Pencil, onSelect: onOpen},
            {
              label: 'Check again',
              icon: RefreshCw,
              onSelect: () => readAgain.mutate(),
            },
            ...(offersLogOut(agent)
              ? [
                  {
                    label: 'Log out…',
                    icon: LogOut,
                    danger: true,
                    onSelect: onLogOut,
                  },
                ]
              : []),
          ]}
        />
      </span>
    </div>
  );
}

/**
 * A coding agent opened in place: its head with its tool, when its options
 * were read and whether it can run; then its defaults to change, or, while
 * it can't run, why and what to do.
 */
function OpenAgent({
  agent,
  onClose,
  onLogOut,
}: {
  agent: CodingAgent;
  onClose: () => void;
  onLogOut: () => void;
}) {
  const readAgain = useReadAgentsAgain();
  const [error, setError] = useState<string | null>(null);
  const cli = cliOf(agent);

  async function check(): Promise<void> {
    setError(null);
    try {
      await readAgain.mutateAsync();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <section
      aria-label={agent.name}
      className="flex flex-col gap-14 bg-raised px-20 pt-12 pb-14 transition duration-180 starting:opacity-0"
    >
      <div className="flex items-center gap-12">
        <AgentLogo agent={agent.id} size={16} />
        <button
          type="button"
          onClick={onClose}
          aria-expanded
          className="cursor-default text-body text-fg outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
        >
          {agent.name}
        </button>
        {cli && <span className="font-mono text-small text-faint">{cli}</span>}
        <span className="flex-1" />
        {agent.status === 'ready' && agent.readAt !== null && (
          <ReadAt agent={agent} at={agent.readAt} onCheck={check} />
        )}
        <SignInState status={agent.status} />
        {offersLogOut(agent) && (
          <TextAction kind="add" icon={LogOut} onClick={onLogOut}>
            Log out
          </TextAction>
        )}
      </div>
      {agent.status === 'ready' ? (
        <AgentDefaults agent={agent} onDone={onClose} />
      ) : (
        <div className="pl-28">
          <AgentProblem agent={agent} onCheck={check} />
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 pl-28 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
    </section>
  );
}

/** When the agent last said what it offers, and the button that asks it again. */
function ReadAt({
  agent,
  at,
  onCheck,
}: {
  agent: CodingAgent;
  at: Date;
  onCheck: () => unknown;
}) {
  const now = useNow();
  const age = ageOf(at, now);
  return (
    <span className="flex items-center gap-6 text-small text-faint">
      {age === 'now' ? 'options read just now' : `options read ${age} ago`}
      <IconButton
        icon={RefreshCw}
        label={`Read ${agent.name}'s options again`}
        onClick={onCheck}
        size={12}
      />
    </span>
  );
}
