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
  Folder,
  GitCompare,
  List,
  ListChecks,
  NotebookText,
  Plus,
  SquareKanban,
  Tag,
} from 'lucide-react';
import {useProject} from '@/api/projects';
import {useTasks} from '@/api/tasks';
import {useTaskActions} from '@/features/tasks/hooks/use-task-actions';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useDialogs} from '@/stores/dialogs';
import {isActive} from '@/utils/task-status';
import {changedFiles} from './changed-files';

const PAGES = [
  {page: 'overview', label: 'Overview', icon: NotebookText},
  {page: 'facts', label: 'Facts', icon: List},
  {page: 'tags', label: 'Tags', icon: Tag},
  {page: 'folders', label: 'Folders', icon: Folder},
] as const;

/**
 * The open project's pages: its board, its details, and its active tasks'
 * pages. Its chats are in the chat's switcher.
 */
export function ProjectSidebar({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  const {data: tasks} = useTasks(projectId);
  const openNewTask = useDialogs(s => s.openNewTask);
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const {taskId: openTaskId} = useParams({strict: false});
  /** The page shown is this one, of this task if it is a task's. */
  const at = (route: string, taskId?: string) =>
    routeId === route && (taskId === undefined || taskId === openTaskId);
  if (!project) return null;
  // A cancelled task is listed, faint, only while one of its pages is open.
  const active = tasks.filter(
    t => isActive(t) || (t.id === openTaskId && t.cancelledAt !== null),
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
      <SidebarItem
        icon={SquareKanban}
        label="Board"
        count={tasks.filter(t => t.cancelledAt === null).length}
        open={at('/projects/$projectId/tasks')}
        render={<Link to="/projects/$projectId/tasks" params={{projectId}} />}
      />
      <SidebarSection title="Project">
        {PAGES.map(({page, label, icon}) => (
          <SidebarItem
            key={page}
            icon={icon}
            label={label}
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
              at('/projects/$projectId/tasks/$taskId/items/$number', taskId);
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
          faint={task.cancelledAt !== null}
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
            // Nothing changed, no count.
            {...(files > 0 && {count: files})}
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
