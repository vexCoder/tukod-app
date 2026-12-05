import {useQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/**
 * Where the chat runs, under its head: its project and that project's
 * folder, like `linkhq · W:\work\linkhq`, or for a chat with no project
 * tukod's own folder, like `tukod · %APPDATA%\tukod`.
 */
export function ChatPlace({projectId}: {projectId: string | null}) {
  const trpc = useTRPC();
  const {data: project} = useQuery({
    ...trpc.projects.getProject.queryOptions({id: projectId ?? ''}),
    enabled: projectId !== null,
  });
  const {data: about} = useQuery({
    ...trpc.about.about.queryOptions(),
    enabled: projectId === null,
  });
  const [name, folder] =
    projectId === null
      ? ['tukod', about?.homeDir]
      : [project?.name, project?.path];
  if (name === undefined || folder === undefined) return null;
  return (
    <p
      role="note"
      aria-label="Where this chat runs"
      title={folder}
      className="flex min-w-0 shrink-0 items-center gap-6 border-b border-line px-14 py-4 text-small text-faint"
    >
      <span className="shrink-0 text-muted">{name}</span>
      <span aria-hidden>·</span>
      <span className="min-w-0 truncate font-mono">{folder}</span>
    </p>
  );
}
