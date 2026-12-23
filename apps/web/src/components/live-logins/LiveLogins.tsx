import {useNavigate} from '@tanstack/react-router';
import {LoginsBanner} from '@tukod/ui';
import {useEnvLogins, usePickLogins} from '@/api/projects';

/**
 * Asks once, over a project's tasks, about what its .env files connect to on
 * other computers: until something is picked for each, tasks go without it.
 */
export function LiveLogins({projectId}: {projectId: string}) {
  const {data: logins = []} = useEnvLogins(projectId);
  const pick = usePickLogins(projectId);
  const navigate = useNavigate();
  const open = logins.filter(({choice}) => choice === null);
  if (open.length === 0) return null;
  return (
    <LoginsBanner
      count={open.length}
      onChoose={() =>
        navigate({to: '/projects/$projectId/folders', params: {projectId}})
      }
      onLeaveOut={() =>
        pick.mutate({
          projectId,
          picks: open.map(({name}) => ({
            name,
            choice: 'leave_out',
            local: null,
          })),
        })
      }
    />
  );
}
