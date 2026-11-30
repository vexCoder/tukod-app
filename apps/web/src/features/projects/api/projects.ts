// Projects through the query cache: listing them, adding one from a repo or
// making a new repo, and changing a project's name or other folders.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type {Project} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

export function useProjects() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.projects.listProjects.queryOptions());
}

/** The project, or `null` once it is gone. */
export function useProject(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.getProject.queryOptions({id: projectId}),
  );
}

/** The project, while the rest of a screen doesn't need it to show. */
export function useProjectIfLoaded(projectId: string | undefined) {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.projects.getProject.queryOptions({id: projectId ?? ''}),
    enabled: projectId !== undefined,
  });
}

/** Puts a new project in the list and in its own place in the cache. */
function useRemember() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (project: Project) => {
    queryClient.setQueryData(trpc.projects.listProjects.queryKey(), old =>
      old ? [...old, project] : [project],
    );
    queryClient.setQueryData(
      trpc.projects.getProject.queryKey({id: project.id}),
      project,
    );
  };
}

export function useAddProject() {
  const trpc = useTRPC();
  const remember = useRemember();
  return useMutation(
    trpc.projects.addProject.mutationOptions({onSuccess: remember}),
  );
}

export function useCreateProject() {
  const trpc = useTRPC();
  const remember = useRemember();
  return useMutation(
    trpc.projects.createProject.mutationOptions({onSuccess: remember}),
  );
}

/** Changes the name or the other folders; the project shows the change at once. */
export function useUpdateProject() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.updateProject.mutationOptions({
      onSuccess: (_, {id, name, folders}) => {
        const edit = (project: Project): Project => ({
          ...project,
          ...(name !== undefined && {name: name.trim()}),
          ...(folders !== undefined && {folders}),
        });
        queryClient.setQueryData(trpc.projects.getProject.queryKey({id}), old =>
          old ? edit(old) : old,
        );
        queryClient.setQueryData(trpc.projects.listProjects.queryKey(), old =>
          old?.map(p => (p.id === id ? edit(p) : p)),
        );
      },
    }),
  );
}

/** The repo a folder is in, and its branches. Refused for a folder in no repo. */
export function useInspectFolder() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (folder: string) =>
    queryClient.fetchQuery({
      ...trpc.projects.inspectFolder.queryOptions({folder}),
      staleTime: 0,
    });
}

/** Asks for a folder with the platform's dialog: `null` if they cancel. */
export function usePickFolder() {
  const trpc = useTRPC();
  return useMutation(trpc.dialogs.pickFolder.mutationOptions());
}
