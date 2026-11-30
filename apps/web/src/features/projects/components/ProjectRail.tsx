import {useQuery} from '@tanstack/react-query';
import {Link, useMatchRoute} from '@tanstack/react-router';
import {Rail, RailButton, RailProject, type RailActivity} from '@tukod/ui';
import {Plus, Settings, Workflow} from 'lucide-react';
import type {Chat, Project} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useDialogs} from '@/stores/dialogs';
import {useProjects} from '../api/projects';

/** What a project's agents are doing, as its badge shows: one waiting on you wins. */
export function activityOf(
  chats: ReadonlyArray<Pick<Chat, 'status'>>,
): RailActivity | undefined {
  if (chats.some(c => c.status === 'waiting')) return 'needs-you';
  if (chats.some(c => c.status === 'working')) return 'working';
  return undefined;
}

function ProjectSlot({project, open}: {project: Project; open: boolean}) {
  const trpc = useTRPC();
  const {data: chats = []} = useQuery(
    trpc.sessions.listProjectSessions.queryOptions({projectId: project.id}),
  );
  return (
    <RailProject
      projectKey={project.key}
      name={project.name}
      open={open}
      activity={activityOf(chats)}
      render={
        <Link to="/projects/$projectId" params={{projectId: project.id}} />
      }
    />
  );
}

/** Every project as a badge, then Add project; Workflows and Settings at the bottom. */
export function ProjectRail({openProjectId}: {openProjectId?: string}) {
  const {data: projects} = useProjects();
  const openAddProject = useDialogs(s => s.openAddProject);
  const matchRoute = useMatchRoute();
  return (
    <Rail
      footer={
        <>
          <RailButton
            icon={Workflow}
            label="Workflows"
            open={Boolean(matchRoute({to: '/workflows', fuzzy: true}))}
            render={<Link to="/workflows" />}
          />
          <RailButton
            icon={Settings}
            label="Settings"
            open={Boolean(matchRoute({to: '/settings'}))}
            render={<Link to="/settings" />}
          />
        </>
      }
    >
      {projects.map(project => (
        <ProjectSlot
          key={project.id}
          project={project}
          open={project.id === openProjectId}
        />
      ))}
      <RailButton icon={Plus} label="Add project" onClick={openAddProject} />
    </Rail>
  );
}
