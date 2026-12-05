import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {SessionsButton} from '@tukod/ui';
import {useChatDock} from '@/stores/chat-dock';
import {
  useRunningSessions,
  useStopAllSessions,
  useStopRunning,
} from '../api/running';
import {placeOf, rowOf} from '../utils/running';

/**
 * The window bar's sessions cell, on every screen: how many sessions run in
 * every project, and their list, to open or stop one, or stop them all.
 */
export function SessionsCell() {
  const sessions = useRunningSessions();
  const stop = useStopRunning();
  const stopAll = useStopAllSessions();
  const show = useChatDock(s => s.show);
  const navigate = useNavigate();
  const here = useParams({strict: false}).projectId;
  const onWorkflows = useRouterState({
    select: s => s.location.pathname.startsWith('/workflows'),
  });

  function open(id: string): void {
    const session = sessions.find(s => s.sessionId === id);
    if (!session) return;
    const place = placeOf(session);
    switch (place.kind) {
      case 'chat':
        show(place.projectId, place.sessionId);
        // A chat with no project opens on the workflows' pages, unless there.
        if (place.projectId === null) {
          if (!onWorkflows) void navigate({to: '/workflows'});
          return;
        }
        // In its project already, the page stays as it is.
        if (place.projectId !== here) {
          void navigate({
            to: '/projects/$projectId',
            params: {projectId: place.projectId},
          });
        }
        return;
      case 'item':
        void navigate({
          to: '/projects/$projectId/tasks/$taskId/items/$number',
          params: {
            projectId: place.projectId,
            taskId: place.taskId,
            number: place.number,
          },
        });
        return;
      case 'board':
        void navigate({
          to: '/projects/$projectId/tasks/$taskId/board',
          params: {projectId: place.projectId, taskId: place.taskId},
        });
    }
  }

  return (
    <SessionsButton
      sessions={sessions.map(rowOf)}
      onOpen={open}
      // A stop that fails leaves the row: it still runs.
      onStop={id => stop.mutateAsync({sessionId: id}).catch(() => {})}
      onStopAll={() => stopAll.mutateAsync().catch(() => {})}
    />
  );
}
