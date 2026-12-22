// A task's Context property: each of its agents' sessions, how full its
// window is, and its breakdown on demand, read only when asked.
import {useQueries} from '@tanstack/react-query';
import {ContextBreakdown, type ContextEntry, ContextProperty} from '@tukod/ui';
import {useState} from 'react';
import {useReadContext} from '@/api/context';
import {useNow} from '@/hooks/use-now';
import type {SessionEvent} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {isStale, readAgo} from '@/utils/context/read';
import {usageOf} from '@/utils/context/usage';
import {contextWho} from '../../utils/task/properties';

export interface TaskContextProps {
  /** The task's key and its named agents' sessions, oldest first. */
  task: {
    key: string;
    sessions: ReadonlyArray<{
      id: string;
      agentId: string | null;
      agent: string;
    }>;
  };
  /** Its board's named agents, to name each session's. */
  agents: ReadonlyArray<{id: string; name: string}>;
  /** Each session's stream, by id, for the agent's live total. */
  feeds: Readonly<Record<string, {events: readonly SessionEvent[]}>>;
}

/** Nothing while the task has no session. */
export function TaskContext({task, agents, feeds}: TaskContextProps) {
  const trpc = useTRPC();
  const now = useNow();
  const read = useReadContext();
  const [picked, setPicked] = useState<string | null>(null);
  /** Sessions whose agent was asked and said nothing of what fills its context. */
  const [silent, setSilent] = useState<ReadonlySet<string>>(new Set());
  const lasts = useQueries({
    queries: task.sessions.map(session =>
      trpc.sessions.lastContext.queryOptions({sessionId: session.id}),
    ),
  });
  if (task.sessions.length === 0) return null;

  const lastOf = (id: string) =>
    lasts[task.sessions.findIndex(s => s.id === id)]?.data ?? null;
  const liveOf = (id: string) => usageOf(feeds[id]?.events ?? []);
  const readingOf = (id: string) =>
    read.isPending && read.variables?.sessionId === id;

  function readContext(sessionId: string): void {
    read.mutate(
      {sessionId},
      {
        onSuccess: report =>
          setSilent(old => {
            const next = new Set(old);
            if (report === null) next.add(sessionId);
            else next.delete(sessionId);
            return next;
          }),
      },
    );
  }

  const entries: ContextEntry[] = task.sessions.map(session => {
    const last = lastOf(session.id);
    const live = liveOf(session.id);
    return {
      id: session.id,
      who: contextWho(session, agents, task.key).entry,
      report: last?.report ?? null,
      usage:
        live ??
        (last ? {used: last.report.used, size: last.report.size} : null),
      read: last ? `read ${readAgo(last.at, now)}` : null,
    };
  });

  return (
    <ContextProperty
      entries={entries}
      picked={picked}
      onPick={setPicked}
      onRead={readContext}
      breakdown={id => {
        const session = task.sessions.find(s => s.id === id)!;
        const last = lastOf(id);
        return (
          <ContextBreakdown
            who={contextWho(session, agents, task.key).head}
            report={last?.report ?? null}
            live={liveOf(id)}
            readAgo={last ? readAgo(last.at, now) : undefined}
            stale={last ? isStale(last.at, now) : false}
            reading={readingOf(id)}
            totalOnly={silent.has(id)}
            onRead={() => readContext(id)}
          />
        );
      }}
    />
  );
}
