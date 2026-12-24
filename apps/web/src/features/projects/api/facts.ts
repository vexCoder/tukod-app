// A project's facts through the query cache: the list, and each change to
// it, which the list shows at once.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type {Fact} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

/** In their order. */
export function useFacts(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.facts.listFacts.queryOptions({projectId}),
  );
}

/** Adds a fact at the end, or replaces the one with its key in its place. */
export function useSetFact(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.facts.setFact.mutationOptions({
      onSuccess: fact =>
        queryClient.setQueryData(
          trpc.projects.facts.listFacts.queryKey({projectId}),
          old =>
            !old
              ? [fact]
              : old.some(f => f.key === fact.key)
                ? old.map(f => (f.key === fact.key ? fact : f))
                : [...old, fact],
        ),
    }),
  );
}

export function useRemoveFact(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.facts.removeFact.mutationOptions({
      onSuccess: (_, {key}) =>
        queryClient.setQueryData(
          trpc.projects.facts.listFacts.queryKey({projectId}),
          old => old?.filter(f => f.key !== key),
        ),
    }),
  );
}

/** What a fact editor saves. */
export type FactDraft = Pick<Fact, 'key' | 'label' | 'value' | 'labelIds'>;

/**
 * Saves a fact. Under a new key, it is set there and the one under its old
 * key goes, so the project never has neither.
 */
export function useSaveFact(projectId: string) {
  const set = useSetFact(projectId);
  const remove = useRemoveFact(projectId);
  return async (draft: FactDraft, oldKey?: string): Promise<Fact> => {
    const saved = await set.mutateAsync({projectId, ...draft});
    if (oldKey !== undefined && oldKey !== draft.key) {
      await remove.mutateAsync({projectId, key: oldKey});
    }
    return saved;
  };
}
