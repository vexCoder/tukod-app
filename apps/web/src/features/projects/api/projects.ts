// Projects through the query cache: adding one from a repo or making a new
// repo, changing its name or folders, removing one, picking a folder, and
// what a folder is. The list and one project, which other domains read too, are in
// `@/api/projects`.
import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Project} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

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

/** Asks for a folder with the platform's dialog: `null` if they cancel. */
export function usePickFolder() {
  const trpc = useTRPC();
  return useMutation(trpc.dialogs.pickFolder.mutationOptions());
}

/** Asks for a file, in the folder given if one is. `null` if it is cancelled. */
export function usePickFile() {
  const trpc = useTRPC();
  return useMutation(trpc.dialogs.pickFile.mutationOptions());
}

/**
 * Removes a project: its tasks, with their folders, its chats, facts and
 * labels go; its repo stays. Its caches are left to whoever moves away from it.
 */
export function useRemoveProject() {
  const trpc = useTRPC();
  return useMutation(trpc.projects.removeProject.mutationOptions());
}
