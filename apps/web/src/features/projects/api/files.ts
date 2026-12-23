// A project's files and their versions through the query cache. What is in a
// version is read when it is opened, and forgotten once it is closed.
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** What is in a version now; in the project's own file for `null`. */
export function useVersionContent(fileId: string, id: string | null) {
  const trpc = useTRPC();
  return useQuery(
    trpc.projects.files.readVersion.queryOptions(
      {fileId, id},
      {staleTime: 0, gcTime: 0},
    ),
  );
}

/** Each change to the files and their versions, after which the list is read again. */
export function useFileChanges(projectId: string) {
  const {files} = useTRPC().projects;
  const queryClient = useQueryClient();
  const onSuccess = () =>
    queryClient.invalidateQueries({
      queryKey: files.listFiles.queryKey({projectId}),
    });
  return {
    addFile: useMutation(files.addFile.mutationOptions({onSuccess})),
    removeFile: useMutation(files.removeFile.mutationOptions({onSuccess})),
    addVersion: useMutation(files.addVersion.mutationOptions({onSuccess})),
    renameVersion: useMutation(
      files.renameVersion.mutationOptions({onSuccess}),
    ),
    saveVersion: useMutation(files.saveVersion.mutationOptions({onSuccess})),
    removeVersion: useMutation(
      files.removeVersion.mutationOptions({onSuccess}),
    ),
  };
}
