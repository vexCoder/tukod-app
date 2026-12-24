// Each route's component: it reads the route's params and hands them to its
// feature's screen, inside the app's frame.
import {getRouteApi, Outlet} from '@tanstack/react-router';
import {EmptyLayout, EmptyState} from '@tukod/ui';
import {FolderX, Workflow} from 'lucide-react';
import {useProject, useProjects} from '@/api/projects';
import {FactsScreen} from '@/features/projects/components/facts/FactsScreen';
import {EnvScreen} from '@/features/projects/components/env/EnvScreen';
import {FilesScreen} from '@/features/projects/components/files/FilesScreen';
import {FoldersScreen} from '@/features/projects/components/folders/FoldersScreen';
import {FirstLaunch} from '@/features/projects/components/list/FirstLaunch';
import {OverviewScreen} from '@/features/projects/components/overview/OverviewScreen';
import {LabelsScreen} from '@/features/projects/components/labels/LabelsScreen';
import {SettingsScreen} from '@/features/settings/components/SettingsScreen';
import {SettingsSidebar} from '@/features/settings/components/SettingsSidebar';
import {pageOf} from '@/features/settings/utils/pages';
import {BoardScreen} from '@/features/tasks/components/board/BoardScreen';
import {ListScreen} from '@/features/tasks/components/list/ListScreen';
import {ChangesScreen} from '@/features/tasks/components/changes/ChangesScreen';
import {TaskScreen} from '@/features/tasks/components/task/TaskScreen';
import {PlaceScreen} from '@/features/tasks/components/place/PlaceScreen';
import {WorkItemScreen} from '@/features/tasks/components/work-item/WorkItemScreen';
import {WorkflowEditor} from '@/features/workflows/components/WorkflowEditor';
import {WorkflowsSidebar} from '@/features/workflows/components/WorkflowsSidebar';
import {AppFrame} from './layout/AppFrame';
import {ProjectSidebar} from './layout/ProjectSidebar';

const project = getRouteApi('/projects/$projectId');
const task = getRouteApi('/projects/$projectId/tasks/$taskId');
const changes = getRouteApi('/projects/$projectId/tasks/$taskId/changes');
const workItem = getRouteApi(
  '/projects/$projectId/tasks/$taskId/items/$number',
);
const place = getRouteApi('/projects/$projectId/tasks/$taskId/scope/$place');
const workflow = getRouteApi('/workflows/$workflowId');
const settings = getRouteApi('/settings');

/** Before there is any project: no rail, which comes with the first one. */
export function FirstLaunchRoute() {
  const {data: projects} = useProjects();
  return (
    <AppFrame rail={projects.length > 0}>
      <FirstLaunch />
    </AppFrame>
  );
}

export function ProjectLayout() {
  const {projectId} = project.useParams();
  const {data: found} = useProject(projectId);
  if (found === null) {
    return (
      <AppFrame>
        <EmptyLayout>
          <EmptyState icon={FolderX} title="This project is gone">
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
      </AppFrame>
    );
  }
  return (
    <AppFrame
      projectId={projectId}
      sidebar={<ProjectSidebar projectId={projectId} />}
    >
      <Outlet />
    </AppFrame>
  );
}

/** The project's tasks as a list. */
export function ListRoute() {
  return <ListScreen projectId={project.useParams().projectId} />;
}

/** The project's board. */
export function BoardRoute() {
  return <BoardScreen projectId={project.useParams().projectId} />;
}

export function OverviewRoute() {
  return <OverviewScreen projectId={project.useParams().projectId} />;
}

export function FactsRoute() {
  return <FactsScreen projectId={project.useParams().projectId} />;
}

export function LabelsRoute() {
  return <LabelsScreen projectId={project.useParams().projectId} />;
}

export function FoldersRoute() {
  return <FoldersScreen projectId={project.useParams().projectId} />;
}

export function EnvRoute() {
  return <EnvScreen projectId={project.useParams().projectId} />;
}

export function FilesRoute() {
  return <FilesScreen projectId={project.useParams().projectId} />;
}

export function TaskRoute() {
  const {projectId, taskId} = task.useParams();
  return <TaskScreen projectId={projectId} taskId={taskId} />;
}

export function ChangesRoute() {
  const {projectId, taskId} = changes.useParams();
  const {item} = changes.useSearch();
  return <ChangesScreen projectId={projectId} taskId={taskId} item={item} />;
}

export function WorkItemRoute() {
  const {projectId, taskId, number} = workItem.useParams();
  return (
    <WorkItemScreen projectId={projectId} taskId={taskId} number={number} />
  );
}

export function PlaceRoute() {
  const {projectId, taskId, place: which} = place.useParams();
  return <PlaceScreen projectId={projectId} taskId={taskId} place={which} />;
}

/** The workflows' pages: their chats have no project. */
export function WorkflowsLayout() {
  return (
    <AppFrame chatProjectId={null} sidebar={<WorkflowsSidebar />}>
      <Outlet />
    </AppFrame>
  );
}

/** /workflows while none is saved. */
export function NoWorkflowsRoute() {
  return (
    <EmptyLayout>
      <EmptyState icon={Workflow} title="No saved workflows">
        A project’s board runs on a saved workflow. Make one with New workflow,
        the + at the top of the sidebar.
      </EmptyState>
    </EmptyLayout>
  );
}

export function WorkflowRoute() {
  const {workflowId} = workflow.useParams();
  return <WorkflowEditor workflowId={workflowId} />;
}

/** The app's settings, a page at a time, with their own sidebar and no chat. */
export function SettingsRoute() {
  const page = pageOf(settings.useSearch().page);
  return (
    <AppFrame sidebar={<SettingsSidebar page={page} />}>
      <SettingsScreen page={page} />
    </AppFrame>
  );
}
