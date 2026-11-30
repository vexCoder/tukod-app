// How full a chat's context is, in its header: a live chip that drops its
// breakdown below, read only when asked.
import {ContextBreakdown, ContextChip} from '@tukod/ui';
import {useState} from 'react';
import {useReadContext} from '@/api/context';
import {useLastContext} from '../api/context';
import {useNow} from '@/hooks/use-now';
import type {SessionEvent} from '@/lib/api';
import {isStale, readAgo} from '@/utils/context/read';
import {usageOf} from '@/utils/context/usage';

export interface ChatContextProps {
  sessionId: string;
  /** Whose context, like "Chat 3". */
  who: string;
  /** The chat's stream, for the agent's live total. */
  events: readonly SessionEvent[];
}

/**
 * A dash until the agent says how full its window is, or its context is
 * read. Give it a `key` per chat, so another chat starts afresh.
 */
export function ChatContext({sessionId, who, events}: ChatContextProps) {
  const now = useNow();
  const {data: last = null} = useLastContext(sessionId);
  const read = useReadContext();
  /** The agent was asked and said nothing of what fills its context. */
  const [silent, setSilent] = useState(false);
  const live = usageOf(events);
  const usage =
    live ?? (last ? {used: last.report.used, size: last.report.size} : null);

  const readIt = () =>
    read.mutate({sessionId}, {onSuccess: report => setSilent(report === null)});
  return (
    <ContextChip
      usage={usage}
      breakdown={
        <ContextBreakdown
          who={who}
          report={last?.report ?? null}
          live={live}
          readAgo={last ? readAgo(last.at, now) : undefined}
          stale={last ? isStale(last.at, now) : false}
          reading={read.isPending}
          totalOnly={silent}
          onRead={readIt}
        />
      }
    />
  );
}
