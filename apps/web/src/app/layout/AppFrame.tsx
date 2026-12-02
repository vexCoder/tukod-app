import {useMutation} from '@tanstack/react-query';
import {useRouterState} from '@tanstack/react-router';
import {AppShell, WindowBar, WindowCell, WindowToggle} from '@tukod/ui';
import {MessageSquare, Minus, Square, X} from 'lucide-react';
import {type ReactNode, useEffect} from 'react';
import {
  BarCellsSlot,
  BarSlots,
  BarStartSlot,
} from '@/components/layout/bar-slots';
import {ChatDock} from '@/features/chats/components/ChatDock';
import {AddProjectDialog} from '@/features/projects/components/list/AddProjectDialog';
import {ProjectRail} from '@/features/projects/components/list/ProjectRail';
import {NewTaskDialog} from '@/features/tasks/components/list/NewTaskDialog';
import {useTRPC} from '@/lib/trpc';
import {useChatDock} from '@/stores/chat-dock';
import {usePlaces} from '@/stores/places';

export interface AppFrameProps {
  /** The project shown, open on the rail, whose chat the dock holds. */
  projectId?: string;
  /** The project whose chat the dock holds on a page of the app's own, like the workflows. */
  chatProjectId?: string;
  /** The open project's pages, or the workflows'. */
  sidebar?: ReactNode;
  children: ReactNode;
}

/**
 * The app around every screen: the rail, the sidebar, the window bar with
 * the screen's own part, the screen, and the chat docked right. It keeps
 * the page last open in each project.
 */
export function AppFrame({
  projectId,
  chatProjectId = projectId,
  sidebar,
  children,
}: AppFrameProps) {
  const dockOpen = useChatDock(s => s.open);
  const dockWidth = useChatDock(s => s.width);
  const setDockWidth = useChatDock(s => s.setWidth);
  const href = useRouterState({select: s => s.location.href});
  const setLastPage = usePlaces(s => s.setLastPage);
  useEffect(() => {
    if (projectId !== undefined && href.startsWith(`/projects/${projectId}/`)) {
      setLastPage(projectId, href);
    }
  }, [projectId, href, setLastPage]);
  return (
    <BarSlots>
      <AppShell
        chatWidth={dockWidth}
        onChatWidthChange={setDockWidth}
        rail={<ProjectRail openProjectId={projectId} />}
        sidebar={sidebar}
        bar={<AppBar projectId={chatProjectId} />}
        chat={
          chatProjectId !== undefined && dockOpen ? (
            <ChatDock projectId={chatProjectId} />
          ) : undefined
        }
      >
        {children}
      </AppShell>
      <AddProjectDialog />
      <NewTaskDialog />
    </BarSlots>
  );
}

/** The window bar: the screen's part, the chat's toggle, and the window's buttons. */
function AppBar({projectId}: {projectId?: string}) {
  const trpc = useTRPC();
  const {open, setOpen} = useChatDock();
  const minimize = useMutation(trpc.window.minimize.mutationOptions());
  const maximize = useMutation(trpc.window.toggleMaximize.mutationOptions());
  const close = useMutation(trpc.window.close.mutationOptions());
  return (
    <WindowBar
      cells={
        <>
          <BarCellsSlot />
          {projectId !== undefined && (
            <WindowToggle
              icon={MessageSquare}
              label="Chat"
              pressed={open}
              onPressedChange={setOpen}
            />
          )}
          <WindowCell
            icon={Minus}
            label="Minimise"
            onClick={() => minimize.mutate()}
          />
          <WindowCell
            icon={Square}
            label="Maximise"
            onClick={() => maximize.mutate()}
          />
          <WindowCell
            icon={X}
            label="Close"
            tone="close"
            onClick={() => close.mutate()}
          />
        </>
      }
    >
      <BarStartSlot />
    </WindowBar>
  );
}
