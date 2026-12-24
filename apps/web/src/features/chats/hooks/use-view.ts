import {useQuery} from '@tanstack/react-query';
import {useParams, useRouterState} from '@tanstack/react-router';
import {useTRPC} from '@/lib/trpc';
import {viewOf, workflowNameOf} from '@/lib/view';

/** Where the person is now, as the project's agent is told it: `TUK-12's board`. */
export function useView(): string | undefined {
  const trpc = useTRPC();
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const {taskId, number, place, workflowId} = useParams({strict: false});
  const {data: whole} = useQuery({
    ...trpc.workflows.getWorkflow.queryOptions({id: workflowId ?? ''}),
    enabled: workflowId !== undefined,
  });
  const {data: task} = useQuery({
    ...trpc.tasks.getTask.queryOptions({id: taskId ?? ''}),
    enabled: taskId !== undefined,
  });
  return viewOf(routeId, {
    task: task?.key,
    item: number === undefined ? undefined : `W${number}`,
    place: typeof place === 'number' ? `S${place}` : undefined,
    workflow: workflowNameOf(whole?.workflow),
  });
}
