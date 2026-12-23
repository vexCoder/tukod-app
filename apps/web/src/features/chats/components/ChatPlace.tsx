import {useQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/**
 * Where the chat runs, under its head: its project and that project's
 * folder, like `linkhq · W:\work\linkhq`.
 */
export function ChatPlace({projectId}: {projectId: string}) {
  const trpc = useTRPC();
  const {data: project} = useQuery(
    trpc.projects.getProject.queryOptions({id: projectId}),
  );
  if (!project) return null;
  return (
    <p
      role="note"
      aria-label="Where this chat runs"
      title={project.path}
      className="flex min-w-0 shrink-0 items-center gap-6 border-b border-line px-14 py-4 text-small text-faint"
    >
      <span className="shrink-0 text-muted">{project.name}</span>
      <span aria-hidden>·</span>
      <span className="min-w-0 truncate font-mono">{project.path}</span>
    </p>
  );
}
