import {useQuery} from '@tanstack/react-query';
import {Link, useParams, useRouterState} from '@tanstack/react-router';
import {
  ContextMenu,
  IconButton,
  Sidebar,
  SidebarItem,
  SidebarSection,
  SidebarTask,
} from '@tukod/ui';
import {
  Files,
  Folder,
  GitCompare,
  KeyRound,
  List,
  ListChecks,
  NotebookText,
  Plus,
  Rows3,
  SquareKanban,
  Tag,
} from 'lucide-react';
import {useEnvs, useFiles} from '@/api/files';
import {useProject, useProjectChanges} from '@/api/projects';
import {useTasks} from '@/api/tasks';
import {useFacts} from '@/features/projects/api/facts';
import {useLabels} from '@/features/projects/api/labels';
import {useBoard, useWatchBoard} from '@/features/tasks/api/board';
import {lockedBy} from '@/features/tasks/hooks/read-only';
import {useTaskActions} from '@/features/tasks/hooks/use-task-actions';
import {openTasks} from '@/features/tasks/utils/board/board';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useDialogs} from '@/stores/dialogs';
import {isActive} from '@/utils/task-status';
import {changedFiles} from './changed-files';

const PAGES = [
  {page: 'overview', label: 'Overview', icon: NotebookText},
  {page: 'facts', label: 'Facts', icon: List},
  {page: 'labels', label: 'Labels', icon: Tag},
  {page: 'folders', label: 'Folders', icon: Folder},
  {page: 'env', label: 'Env', icon: KeyRound},
  {page: 'files', label: 'Files', icon: Files},
] as const;

/** A sidebar item's count: none at 0. */
const counted = (count: number) => (count > 0 ? {count} : {});

/**
 * The open project's pages: its tasks as a list and a board, its details,
 * and its active tasks' pages, with how many there are of each. Its chats
 * are in the chat's switcher.
 */
export function ProjectSidebar({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  const {data: tasks} = useTasks(projectId);
  const {data: board} = useBoard(projectId);
  const {data: facts} = useFacts(projectId);
  const {data: labels} = useLabels(projectId);
  const {data: envs} = useEnvs(projectId);
  const {data: files} = useFiles(projectId);
  useProjectChanges(projectId);
  const openNewTask = useDialogs(s => s.openNewTask);
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const {taskId: openTaskId} = useParams({strict: false});
  /** The page shown is this one, of this task if it is a task's. */
  const at = (route: string, taskId?: string) =>
    routeId === route && (taskId === undefined || taskId === openTaskId);
  // The board, the list and a task's pages watch the board themselves.
  useWatchBoard(
    projectId,
    !PAGES.some(({page}) => at(`/projects/$projectId/${page}`)),
  );
  if (!project) return null;
  const counts = {
    overview: 0,
    facts: facts.length,
    labels: labels.length,
    // Its repo, then its other folders.
    folders: 1 + project.folders.length,
    // Default, then the ones added.
    env: 1 + envs.length,
    files: files.length,
  };
  // A cancelled or archived task is listed, faint, only while one of its
  // pages is open.
  const active = tasks.filter(
    t => isActive(t) || (t.id === openTaskId && lockedBy(t) !== null),
  );
  return (
    <Sidebar
      title={project.name}
      actions={
        <IconButton
          icon={Plus}
          size={16}
          label="New task"
          onClick={() => openNewTask(projectId)}
          className="size-26 hover:bg-hover"
        />
      }
    >
      <SidebarSection title="Tasks">
        <SidebarItem
          icon={Rows3}
          label="List"
          open={at('/projects/$projectId/list')}
          render={<Link to="/projects/$projectId/list" params={{projectId}} />}
        />
        <SidebarItem
          icon={SquareKanban}
          label="Board"
          {...counted(openTasks(board?.columns ?? [], tasks))}
          open={at('/projects/$projectId/tasks')}
          render={<Link to="/projects/$projectId/tasks" params={{projectId}} />}
        />
      </SidebarSection>
      <SidebarSection title="Project">
        {PAGES.map(({page, label, icon}) => (
          <SidebarItem
            key={page}
            icon={icon}
            label={label}
            {...counted(counts[page])}
            open={at(`/projects/$projectId/${page}`)}
            render={
              <Link to={`/projects/$projectId/${page}`} params={{projectId}} />
            }
          />
        ))}
      </SidebarSection>
      {active.length > 0 && (
        <SidebarSection title="Active tasks">
          {active.map(task => {
            const taskId = task.id;
            const page =
              at('/projects/$projectId/tasks/$taskId/', taskId) ||
              at('/projects/$projectId/tasks/$taskId/items/$number', taskId) ||
              at('/projects/$projectId/tasks/$taskId/scope/$place', taskId);
            const changes = at(
              '/projects/$projectId/tasks/$taskId/changes',
              taskId,
            );
            return (
              <TaskEntry
                key={taskId}
                task={task}
                page={page}
                changes={changes}
                defaultOpen={page || changes || active.length === 1}
              />
            );
          })}
        </SidebarSection>
      )}
    </Sidebar>
  );
}

/**
 * A task in the sidebar, opening to its page and its Changes, with how many
 * files it changed; right-click for its menu.
 */
function TaskEntry({
  task,
  page,
  changes,
  defaultOpen,
}: {
  task: Task;
  /** Its page, or one of its work items, is the page shown. */
  page: boolean;
  /** Its Changes is the page shown. */
  changes: boolean;
  defaultOpen: boolean;
}) {
  const trpc = useTRPC();
  const actions = useTaskActions(task);
  const {data: diff} = useQuery(
    trpc.tasks.taskDiff.queryOptions({id: task.id}),
  );
  const files = diff ? changedFiles(diff.patch) : 0;
  const params = {projectId: task.projectId, taskId: task.id};
  return (
    <>
      <ContextMenu actions={actions.items}>
        <SidebarTask
          taskKey={task.key}
          title={task.title}
          defaultOpen={defaultOpen}
          faint={lockedBy(task) !== null}
        >
          <SidebarItem
            nested
            icon={ListChecks}
            label="Task"
            open={page}
            render={
              <Link to="/projects/$projectId/tasks/$taskId" params={params} />
            }
          />
          <SidebarItem
            nested
            icon={GitCompare}
            label="Changes"
            {...counted(files)}
            open={changes}
            render={
              <Link
                to="/projects/$projectId/tasks/$taskId/changes"
                params={params}
              />
            }
          />
        </SidebarTask>
      </ContextMenu>
      {actions.dialogs}
    </>
  );
}
