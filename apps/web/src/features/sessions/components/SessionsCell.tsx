import {useNavigate} from '@tanstack/react-router';
import {SessionsButton} from '@tukod/ui';
import {useOpenChat} from '@/hooks/use-open-chat';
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
  const openChat = useOpenChat();
  const navigate = useNavigate();

  function open(id: string): void {
    const session = sessions.find(s => s.sessionId === id);
    if (!session) return;
    const place = placeOf(session);
    switch (place.kind) {
      case 'chat':
        openChat(place.projectId, place.sessionId);
        return;
      case 'task':
        void navigate({
          to: '/projects/$projectId/tasks/$taskId',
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
