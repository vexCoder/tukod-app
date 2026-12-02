// What can be done to a project from its menu, on the rail or the Overview:
// editing it, and removing it after asking (design/tukod.figcraft, Project
// removal).
import {useQueries, useQuery, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useParams} from '@tanstack/react-router';
import {ConfirmDialog, Icon, type MenuAction} from '@tukod/ui';
import {OctagonX, Pencil, Trash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {messageOf, type Project} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {usePlaces} from '@/stores/places';
import {useProjectEditor} from '@/stores/project-editor';
import {useRemoveProject} from '../api/projects';
import {
  nextProject,
  removalWords,
  workingAgents,
  workingNote,
} from '../utils/removal/removal';

export interface ProjectActions {
  /** The menu's entries: Edit project, then Remove project…. */
  items: MenuAction[];
  /** The dialog its entries open; render it once, beside the menu. */
  dialogs: ReactNode;
}

/**
 * A project's actions. Edit project opens its Overview's head editor.
 * Remove project… asks first, saying what goes; removed while you were in
 * it, the app opens the next project on the rail at the page last open
 * there, or the first launch with none left. Anywhere else, the page stays.
 */
export function useProjectActions(project: Project): ProjectActions {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useRemoveProject();
  const edit = useProjectEditor(s => s.edit);
  const {projectId: shownId} = useParams({strict: false});
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What it loses, read while it asks: its tasks, and its agents on a turn.
  const {data: tasks} = useQuery({
    ...trpc.tasks.listTasks.queryOptions({projectId: project.id}),
    enabled: asking,
  });
  const {data: chats = []} = useQuery({
    ...trpc.sessions.listProjectSessions.queryOptions({projectId: project.id}),
    enabled: asking,
  });
  const boards = useQueries({
    queries: (tasks ?? []).map(task => ({
      ...trpc.tasks.board.listWorkItems.queryOptions({taskId: task.id}),
      enabled: asking,
    })),
  });
  const working = workingAgents([
    ...chats,
    ...boards.flatMap(board =>
      (board.data ?? []).flatMap(item => item.sessions),
    ),
  ]);
  const words = removalWords(project, tasks?.length);
  const note = workingNote(working);

  const items: MenuAction[] = [
    {
      label: 'Edit project',
      icon: Pencil,
      onSelect: () => {
        edit(project.id);
        void navigate({
          to: '/projects/$projectId/overview',
          params: {projectId: project.id},
        });
      },
    },
    {
      label: 'Remove project…',
      icon: Trash2,
      danger: true,
      onSelect: () => {
        setError(null);
        setAsking(true);
      },
    },
  ];

  async function confirm(): Promise<void> {
    setError(null);
    const listKey = trpc.projects.listProjects.queryKey();
    const next = nextProject(
      queryClient.getQueryData(listKey) ?? [],
      project.id,
    );
    try {
      await remove.mutateAsync({id: project.id});
    } catch (e) {
      setError(messageOf(e));
      return;
    }
    setAsking(false);
    const places = usePlaces.getState();
    const lastPage = next ? places.lastPages[next.id] : undefined;
    places.forgetProject(project.id);
    // Its badge leaves the rail at once; its pages stay until left.
    queryClient.setQueryData(listKey, old =>
      old?.filter(p => p.id !== project.id),
    );
    if (shownId === project.id) {
      if (!next) await navigate({to: '/'});
      else if (lastPage) await navigate({href: lastPage});
      else {
        // Its first page.
        await navigate({
          to: '/projects/$projectId/tasks',
          params: {projectId: next.id},
        });
      }
    }
    queryClient.removeQueries({
      queryKey: trpc.projects.getProject.queryKey({id: project.id}),
    });
  }

  const dialogs = (
    <ConfirmDialog
      open={asking}
      onOpenChange={open => {
        if (!open) setAsking(false);
      }}
      title={`Remove ${project.name}?`}
      aside={<span className="text-small text-faint">It can’t be undone.</span>}
      cancelLabel="Keep it"
      confirmLabel="Remove project"
      confirmKind="danger"
      onConfirm={confirm}
      keeps={words.stays}
      note={
        note && (
          <>
            <Icon icon={OctagonX} size={14} />
            {note}
          </>
        )
      }
    >
      {words.goes}
      {error && (
        <span role="alert" className="mt-8 block text-small text-failed">
          {error}
        </span>
      )}
    </ConfirmDialog>
  );

  return {items, dialogs};
}
