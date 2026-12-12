// The coding agents sessions run on, through the query cache: what each
// offers and its defaults, reading them again from the agents themselves,
// and changing the defaults, which shows at once.
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {CodingAgent} from '@/lib/api';
import {useTRPC, useTRPCClient} from '@/lib/trpc';

/**
 * Every coding agent, as the backend last read it. Each is started to ask
 * what it offers, which takes seconds after tukod opens: until then the list
 * is empty and `checking`, and nothing waits for it.
 */
export function useCodingAgents(): {
  agents: CodingAgent[];
  checking: boolean;
} {
  const trpc = useTRPC();
  const {data} = useQuery(trpc.codingAgents.listAgents.queryOptions({}));
  return {agents: data ?? [], checking: data === undefined};
}

/** Asks each coding agent again what it offers, as after a login, and keeps the answer. */
export function useReadAgentsAgain() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.codingAgents.listAgents.query({fresh: true}),
    onSuccess: agents =>
      queryClient.setQueryData(
        trpc.codingAgents.listAgents.queryKey({}),
        agents,
      ),
  });
}

/**
 * Logs in to a coding agent one of the ways it offers, in the browser. It
 * settles once the person has logged in there, which can take minutes;
 * then every agent is read again, that one now running.
 */
export function useLogIn() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.codingAgents.login.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries(
          trpc.codingAgents.listAgents.pathFilter(),
        ),
    }),
  );
}

/** Logs out of a coding agent; then every agent is read again. */
export function useLogOut() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.codingAgents.logout.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries(
          trpc.codingAgents.listAgents.pathFilter(),
        ),
    }),
  );
}

/** Changes a coding agent's defaults: only what is given; `null` is the agent's own. */
export function useSetAgentDefaults() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.codingAgents.setDefaults.mutationOptions({
      onSuccess: (_, {agent, ...changes}) =>
        queryClient.setQueryData(
          trpc.codingAgents.listAgents.queryKey({}),
          old => old?.map(a => (a.id === agent ? withDefaults(a, changes) : a)),
        ),
    }),
  );
}

/** The coding agent with the defaults given laid over its own. */
function withDefaults(
  agent: CodingAgent,
  changes: Partial<CodingAgent['defaults']>,
): CodingAgent {
  const given = Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
  return {...agent, defaults: {...agent.defaults, ...given}};
}
