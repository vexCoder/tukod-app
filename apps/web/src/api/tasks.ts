// What several domains read of tasks, through the query cache: a project's
// tasks.
import {useSuspenseQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

export function useTasks(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.listTasks.queryOptions({projectId}));
}
