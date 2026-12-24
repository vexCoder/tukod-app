import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {type ChatOwner, useChatDock} from '@/stores/chat-dock';

/**
 * Opens a chat in the dock, or the dock as it was without one, going to a
 * page that has its dock first: its project's, or the workflows' for a chat
 * with no project. In its place already, the page stays as it is.
 */
export function useOpenChat(): (owner: ChatOwner, chatId?: string) => void {
  const {show, setOpen} = useChatDock.getState();
  const navigate = useNavigate();
  const here = useParams({strict: false}).projectId;
  const onWorkflows = useRouterState({
    select: s => s.location.pathname.startsWith('/workflows'),
  });
  return (owner, chatId) => {
    if (chatId === undefined) setOpen(true);
    else show(owner, chatId);
    if (owner === null) {
      if (!onWorkflows) void navigate({to: '/workflows'});
    } else if (owner !== here) {
      void navigate({
        to: '/projects/$projectId',
        params: {projectId: owner},
      });
    }
  };
}
