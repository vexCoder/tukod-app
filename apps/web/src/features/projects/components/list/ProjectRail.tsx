import {useQuery} from '@tanstack/react-query';
import {Link, useMatchRoute} from '@tanstack/react-router';
import {Rail, RailButton, RailProject, type RailActivity} from '@tukod/ui';
import {House, Plus, Settings, Workflow} from 'lucide-react';
import {AnimatePresence} from 'motion/react';
import {useProjects} from '@/api/projects';
import type {Chat, Project} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useDialogs} from '@/stores/dialogs';
import {useProjectActions} from '../../hooks/use-project-actions';

/** What a project's agents are doing, as its badge shows: one waiting on you wins. */
export function activityOf(
  chats: ReadonlyArray<Pick<Chat, 'status'>>,
): RailActivity | undefined {
  if (chats.some(c => c.status === 'waiting')) return 'needs-you';
  if (chats.some(c => c.status === 'working')) return 'working';
  return undefined;
}

/** A project's badge, with its menu from a right-click. */
function ProjectSlot({project, open}: {project: Project; open: boolean}) {
  const trpc = useTRPC();
  const {data: chats = []} = useQuery(
    trpc.sessions.listProjectSessions.queryOptions({projectId: project.id}),
  );
  const actions = useProjectActions(project);
  return (
    <>
      <RailProject
        projectKey={project.key}
        name={project.name}
        open={open}
        activity={activityOf(chats)}
        actions={actions.items}
        render={
          <Link to="/projects/$projectId" params={{projectId: project.id}} />
        }
      />
      {actions.dialogs}
    </>
  );
}

/**
 * Every project as a badge, then Add project; Workflows and Settings at the
 * bottom. A project removed shrinks out, and the others close the gap. While
 * there is none, Home leads back to where the first one is added.
 */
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
      {projects.length === 0 && (
        <RailButton icon={House} label="Home" render={<Link to="/" />} />
      )}
      <AnimatePresence initial={false}>
        {projects.map(project => (
          <ProjectSlot
            key={project.id}
            project={project}
            open={project.id === openProjectId}
          />
        ))}
      </AnimatePresence>
      <RailButton icon={Plus} label="Add project" onClick={openAddProject} />
    </Rail>
  );
}
