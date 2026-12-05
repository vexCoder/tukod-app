import {Button, Icon, TextAction} from '@tukod/ui';
import {
  CircleDashed,
  CircleX,
  LogIn as LogInIcon,
  RefreshCw,
} from 'lucide-react';
import {useRef, useState} from 'react';
import {useLogIn} from '@/api/coding-agents';
import {type CodingAgent, messageOf} from '@/lib/api';
import {cliOf} from '../utils/agents';

/**
 * Why a coding agent can't run, in a box where its fields would be: not
 * signed in, not installed, or it couldn't start; what to do about it, and
 * Check again, which reads its sign-in and options again.
 */
export function AgentProblem({
  agent,
  onCheck,
}: {
  agent: CodingAgent;
  onCheck: () => unknown;
}) {
  const {name} = agent;
  const cli = cliOf(agent);
  const said = {
    login: {
      icon: <Icon icon={LogInIcon} className="text-needs-you" />,
      title: `Log in to ${name} first`,
      text: `tukod hasn't seen a login to ${name} work, or ${name} refused a turn because its login expired. Until you log in here, chats and agents can't use ${name}.`,
    },
    missing: {
      icon: <Icon icon={CircleDashed} className="text-faint" />,
      title: `${name} isn't installed`,
      text: `tukod runs ${name} through its command-line tool${cli === null ? '' : `, ${cli},`} and couldn't find it on this computer. Install ${name}, then check again.`,
    },
    failed: {
      icon: <Icon icon={CircleX} className="text-failed" />,
      title: `${name} couldn't start`,
      text: `${agent.problem ?? `${name} stopped before it said what it offers.`} Until it starts, chats and agents can't use ${name}.`,
    },
  }[agent.status === 'ready' ? 'failed' : agent.status];
  return (
    <div className="flex flex-col gap-10 border border-edge bg-raised p-16">
      <p className="flex items-center gap-8 text-body font-semibold text-fg">
        {said.icon}
        {said.title}
      </p>
      <p className="text-body leading-[1.5] text-muted">{said.text}</p>
      {agent.status === 'login' && agent.logins.length > 0 ? (
        <LogIn agent={agent} onCheck={onCheck} />
      ) : (
        <div>
          <Button icon={RefreshCw} onClick={onCheck}>
            Check again
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Logging in to the agent its own way, in the browser: its preferred way,
 * or the other it offers. While the person logs in there, it waits, and
 * Cancel stops waiting here only.
 */
function LogIn({agent, onCheck}: {agent: CodingAgent; onCheck: () => unknown}) {
  const login = useLogIn();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each try's number: one cancelled, or after another, is no longer heard.
  const attempt = useRef(0);
  const [preferred, other] = agent.logins;

  async function logIn(method: string): Promise<void> {
    const at = ++attempt.current;
    setError(null);
    setWaiting(true);
    try {
      await login.mutateAsync({agent: agent.id, method});
    } catch (e) {
      if (at === attempt.current) setError(messageOf(e));
    } finally {
      if (at === attempt.current) setWaiting(false);
    }
  }

  function cancel(): void {
    attempt.current += 1;
    setWaiting(false);
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-12">
        <Button
          kind="primary"
          icon={LogInIcon}
          disabled={waiting}
          onClick={() => void logIn(preferred!.id)}
        >
          {waiting ? 'Waiting for the browser…' : 'Log in'}
        </Button>
        {other && !waiting && (
          <TextAction kind="link" onClick={() => void logIn(other.id)}>
            Use {other.name} instead
          </TextAction>
        )}
        <span className="flex-1" />
        <Button icon={RefreshCw} onClick={onCheck}>
          Check again
        </Button>
      </div>
      {waiting && (
        <p className="flex items-center gap-8 text-small text-muted">
          Finish logging in in your browser.
          <TextAction kind="link" onClick={cancel}>
            Cancel
          </TextAction>
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
    </div>
  );
}
