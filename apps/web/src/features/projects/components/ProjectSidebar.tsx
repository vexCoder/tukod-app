import {Link, useParams, useRouterState} from '@tanstack/react-router';
import {
  IconButton,
  Sidebar,
  SidebarItem,
  SidebarSection,
  SidebarTask,
} from '@tukod/ui';
import {
  List,
  ListChecks,
  ListOrdered,
  MessageSquare,
  NotebookText,
  Plus,
  SquareKanban,
  Tag,
  Folder,
} from 'lucide-react';
import {useChats} from '@/features/chats/api/chats';
import {useTasks} from '@/features/tasks/api/tasks';
import {isActive} from '@/features/tasks/utils/status';
import {useDialogs} from '@/stores/dialogs';
import {useProject} from '../api/projects';

const PAGES = [
  {page: 'overview', label: 'Overview', icon: NotebookText},
  {page: 'facts', label: 'Facts', icon: List},
  {page: 'tags', label: 'Tags', icon: Tag},
  {page: 'folders', label: 'Folders', icon: Folder},
] as const;

/** The open project's pages: its chats and tasks, its details, and its active tasks' pages. */
export function ProjectSidebar({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  const {data: tasks} = useTasks(projectId);
  const {data: chats} = useChats(projectId);
  const openNewTask = useDialogs(s => s.openNewTask);
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const {taskId: openTaskId} = useParams({strict: false});
  /** The page shown is this one, of this task if it is a task's. */
  const at = (route: string, taskId?: string) =>
    routeId === route && (taskId === undefined || taskId === openTaskId);
  if (!project) return null;
  const active = tasks.filter(isActive);
  return (
    <Sidebar
      title={project.name}
      branch={project.baseBranch}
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
        icon={MessageSquare}
        label="Chats"
        count={chats.length}
        open={at('/projects/$projectId/chats')}
        render={<Link to="/projects/$projectId/chats" params={{projectId}} />}
      />
      <SidebarItem
        icon={ListChecks}
        label="Tasks"
        count={tasks.length}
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
            const plan = at('/projects/$projectId/tasks/$taskId/plan', taskId);
            const board =
              at('/projects/$projectId/tasks/$taskId/board', taskId) ||
              at('/projects/$projectId/tasks/$taskId/items/$number', taskId);
            return (
              <SidebarTask
                key={taskId}
                taskKey={task.key}
                title={task.title}
                defaultOpen={plan || board || active.length === 1}
              >
                <SidebarItem
                  nested
                  icon={ListOrdered}
                  label="Plan"
                  open={plan}
                  render={
                    <Link
                      to="/projects/$projectId/tasks/$taskId/plan"
                      params={{projectId, taskId}}
                    />
                  }
                />
                <SidebarItem
                  nested
                  icon={SquareKanban}
                  label="Board"
                  open={board}
                  render={
                    <Link
                      to="/projects/$projectId/tasks/$taskId/board"
                      params={{projectId, taskId}}
                    />
                  }
                />
              </SidebarTask>
            );
          })}
        </SidebarSection>
      )}
    </Sidebar>
  );
}
