// Logging out of a coding agent, after asking, from its row's menu or while
// it is open in place.
import {ConfirmDialog} from '@tukod/ui';
import {type ReactNode, useState} from 'react';
import {useLogOut} from '@/api/coding-agents';
import {type CodingAgent, messageOf} from '@/lib/api';

export interface AgentLogout {
  /** Asks whether to log out of the agent. */
  ask: (agent: CodingAgent) => void;
  /** The question; render it once. */
  dialog: ReactNode;
}

/** Whether the agent is signed in and can be logged out of. */
export function offersLogOut(agent: CodingAgent): boolean {
  return agent.status === 'ready' && agent.canLogOut;
}

/**
 * Logs out of coding agents, each after asking. One that fails says why in
 * the question, which stays open.
 */
export function useAgentLogout(): AgentLogout {
  const logOut = useLogOut();
  const [asked, setAsked] = useState<CodingAgent | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = asked?.name ?? '';

  async function confirm(): Promise<void> {
    if (!asked) return;
    setError(null);
    try {
      await logOut.mutateAsync({agent: asked.id});
      setAsking(false);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return {
    ask: agent => {
      setError(null);
      setAsked(agent);
      setAsking(true);
    },
    dialog: (
      <ConfirmDialog
        open={asking}
        onOpenChange={open => {
          if (!open) setAsking(false);
        }}
        title={`Log out of ${name}?`}
        cancelLabel="Stay logged in"
        confirmLabel="Log out"
        confirmKind="danger"
        onConfirm={confirm}
        keeps="Your chats and tasks stay. Log in again, to this account or another, to carry on with them."
        note={
          error && (
            <span role="alert" className="text-small text-failed">
              {error}
            </span>
          )
        }
      >
        This logs out {name} on this whole computer, in your terminals too.
        Chats and agents can’t use {name} until you log in again, and any
        running now may fail.
      </ConfirmDialog>
    ),
  };
}
