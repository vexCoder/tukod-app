// A chat's last context report, through the query cache.
import {useQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** The session's last context report and when it was read, or null if never. */
export function useLastContext(sessionId: string | null) {
  const trpc = useTRPC();
  return useQuery(
    trpc.sessions.lastContext.queryOptions(
      {sessionId: sessionId ?? ''},
      {enabled: sessionId !== null},
    ),
  );
}
