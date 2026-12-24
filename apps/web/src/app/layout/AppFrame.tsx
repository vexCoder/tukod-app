import {useMutation} from '@tanstack/react-query';
import {useNavigate, useRouterState} from '@tanstack/react-router';
import {
  AppShell,
  CellDot,
  WindowBar,
  WindowCell,
  WindowToggle,
} from '@tukod/ui';
import {MessageSquare, Minus, Settings, Square, X} from 'lucide-react';
import {type ReactNode, Suspense, useEffect} from 'react';
import {
  BarCellsSlot,
  BarSlots,
  BarStartSlot,
} from '@/components/layout/bar-slots';
import {ChatDock} from '@/features/chats/components/ChatDock';
import {AddProjectDialog} from '@/features/projects/components/list/AddProjectDialog';
import {ProjectRail} from '@/features/projects/components/list/ProjectRail';
import {SessionsCell} from '@/features/sessions/components/SessionsCell';
import {useChatDot} from '@/features/sessions/hooks/use-chat-dot';
import {NewTaskDialog} from '@/features/tasks/components/board/NewTaskDialog';
import {TaskDeeds} from '@/features/tasks/components/TaskDeeds';
import {useTRPC} from '@/lib/trpc';
import {useChatDock} from '@/stores/chat-dock';
import {usePlaces} from '@/stores/places';
import {CommandCenter} from '../palette/CommandCenter';

export interface AppFrameProps {
  /** The project shown, open on the rail, whose chat the dock holds. */
  projectId?: string;
  /**
   * Whose chats the dock holds: the project shown's, or `null` for the chats
   * with no project, as on the workflows' pages. None without either.
   */
  chatProjectId?: string | null;
  /**
   * Whether the rail is beside the screen. Without it, as before there is
   * any project, the window bar has a gear for Settings.
   */
  rail?: boolean;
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
  rail = true,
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
        rail={rail && <ProjectRail openProjectId={projectId} />}
        sidebar={sidebar}
        bar={<AppBar projectId={chatProjectId} settings={!rail} />}
        chat={
          chatProjectId !== undefined && dockOpen ? (
            // It loads on its own: the page stays while its chat is asked for.
            <Suspense>
              <ChatDock projectId={chatProjectId} />
            </Suspense>
          ) : undefined
        }
      >
        {children}
      </AppShell>
      <AddProjectDialog />
      <NewTaskDialog />
      <TaskDeeds />
      <CommandCenter chatOwner={chatProjectId} />
    </BarSlots>
  );
}

/**
 * The window bar: the screen's part, the sessions, the chat's toggle, a
 * gear for Settings where no rail has it, and the window's buttons.
 */
function AppBar({
  projectId,
  settings,
}: {
  projectId?: string | null;
  settings: boolean;
}) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const {open, setOpen} = useChatDock();
  const minimize = useMutation(trpc.window.minimize.mutationOptions());
  const maximize = useMutation(trpc.window.toggleMaximize.mutationOptions());
  const close = useMutation(trpc.window.close.mutationOptions());
  return (
    <WindowBar
      cells={
        <>
          <BarCellsSlot />
          <SessionsCell />
          {projectId !== undefined && (
            <ChatToggle
              projectId={projectId}
              open={open}
              onOpenChange={setOpen}
            />
          )}
          {settings && (
            <WindowCell
              icon={Settings}
              label="Settings"
              onClick={() => void navigate({to: '/settings'})}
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

/**
 * The chat's toggle, with a dot while the dock is closed: the project's chat
 * replied since you saw it, or waits on you.
 */
function ChatToggle({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const dot = useChatDot(projectId);
  return (
    <CellDot dot={dot}>
      <WindowToggle
        icon={MessageSquare}
        label="Chat"
        pressed={open}
        onPressedChange={onOpenChange}
      />
    </CellDot>
  );
}
