// Each route's component: it reads the route's params and hands them to its
// feature's screen, inside the app's frame.
import {getRouteApi, Outlet} from '@tanstack/react-router';
import {EmptyLayout, EmptyState} from '@tukod/ui';
import {FolderX, Workflow} from 'lucide-react';
import {useProject, useProjects} from '@/api/projects';
import {FactsScreen} from '@/features/projects/components/facts/FactsScreen';
import {FoldersScreen} from '@/features/projects/components/folders/FoldersScreen';
import {FirstLaunch} from '@/features/projects/components/list/FirstLaunch';
import {OverviewScreen} from '@/features/projects/components/overview/OverviewScreen';
import {TagsScreen} from '@/features/projects/components/tags/TagsScreen';
import {SettingsScreen} from '@/features/settings/components/SettingsScreen';
import {BoardScreen} from '@/features/tasks/components/board/BoardScreen';
import {ChangesScreen} from '@/features/tasks/components/changes/ChangesScreen';
import {TasksScreen} from '@/features/tasks/components/list/TasksScreen';
import {PlanScreen} from '@/features/tasks/components/plan/PlanScreen';
import {WorkItemScreen} from '@/features/tasks/components/work-item/WorkItemScreen';
import {WorkflowEditor} from '@/features/workflows/components/WorkflowEditor';
import {WorkflowsSidebar} from '@/features/workflows/components/WorkflowsSidebar';
import {usePlaces} from '@/stores/places';
import {AppFrame} from './layout/AppFrame';
import {ProjectSidebar} from './layout/ProjectSidebar';

const project = getRouteApi('/projects/$projectId');
const task = getRouteApi('/projects/$projectId/tasks/$taskId');
const changes = getRouteApi('/projects/$projectId/tasks/$taskId/changes');
const workItem = getRouteApi(
  '/projects/$projectId/tasks/$taskId/items/$number',
);
const workflow = getRouteApi('/workflows/$workflowId');

export function FirstLaunchRoute() {
  return (
    <AppFrame>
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

export function TasksRoute() {
  return <TasksScreen projectId={project.useParams().projectId} />;
}

export function OverviewRoute() {
  return <OverviewScreen projectId={project.useParams().projectId} />;
}

export function FactsRoute() {
  return <FactsScreen projectId={project.useParams().projectId} />;
}

export function TagsRoute() {
  return <TagsScreen projectId={project.useParams().projectId} />;
}

export function FoldersRoute() {
  return <FoldersScreen projectId={project.useParams().projectId} />;
}

export function PlanRoute() {
  const {projectId, taskId} = task.useParams();
  return <PlanScreen projectId={projectId} taskId={taskId} />;
}

export function BoardRoute() {
  const {projectId, taskId} = task.useParams();
  return <BoardScreen projectId={projectId} taskId={taskId} />;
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

/** The project last open, while it is still there: its chat stays in reach. */
function useLastProject(): string | undefined {
  const lastProjectId = usePlaces(s => s.lastProjectId);
  const {data: projects} = useProjects();
  return projects.some(p => p.id === lastProjectId)
    ? (lastProjectId ?? undefined)
    : undefined;
}

export function WorkflowsLayout() {
  return (
    <AppFrame chatProjectId={useLastProject()} sidebar={<WorkflowsSidebar />}>
      <Outlet />
    </AppFrame>
  );
}

/** /workflows while none is saved. */
export function NoWorkflowsRoute() {
  return (
    <EmptyLayout>
      <EmptyState icon={Workflow} title="No saved workflows">
        Each new task copies its board from a saved workflow. Make one with New
        workflow, the + at the top of the sidebar.
      </EmptyState>
    </EmptyLayout>
  );
}

export function WorkflowRoute() {
  const {workflowId} = workflow.useParams();
  const {follow} = workflow.useSearch();
  const navigate = workflow.useNavigate();
  return (
    <WorkflowEditor
      workflowId={workflowId}
      follow={follow ?? null}
      onFollow={next =>
        void navigate({
          search: next === null ? {} : {follow: next},
          replace: true,
        })
      }
    />
  );
}

/** The app's settings, beside the last project's pages and its chat. */
export function SettingsRoute() {
  const last = useLastProject();
  return (
    <AppFrame
      projectId={last}
      sidebar={
        last === undefined ? undefined : <ProjectSidebar projectId={last} />
      }
    >
      <SettingsScreen />
    </AppFrame>
  );
}
