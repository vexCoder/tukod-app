import {BoardToast, type BoardToastValue} from '@tukod/ui';
import {Suspense, useEffect, useRef, useState} from 'react';
import type {BoardTask, Workflow} from '@/lib/api';
import {type TaskDeed, useTaskDeeds} from '@/stores/task-deeds';
import {useBoardIfRead} from '../api/board';
import {useAgentSwitch} from '../hooks/use-agent-switch';
import {useMoves} from '../hooks/use-moves';
import {useTaskActions} from '../hooks/use-task-actions';

/**
 * Does what the command palette asks of a task, over whatever page shows:
 * it asks first where the task's own menu does, and says over the page's
 * bottom what a move was refused for or why something failed.
 */
export function TaskDeeds() {
  const asked = useTaskDeeds(s => s.asked);
  const [doing, setDoing] = useState<{
    task: BoardTask;
    deed: TaskDeed;
    times: number;
  } | null>(null);
  // Taken once: a page that shows after doesn't do it again.
  useEffect(() => {
    if (asked === null) return;
    setDoing(was => ({...asked, times: (was?.times ?? 0) + 1}));
    useTaskDeeds.getState().taken();
  }, [asked]);
  if (doing === null) return null;
  return (
    <Suspense>
      <Doing key={doing.times} task={doing.task} deed={doing.deed} />
    </Suspense>
  );
}

function Doing({task, deed}: {task: BoardTask; deed: TaskDeed}) {
  const {data: board} = useBoardIfRead(task.projectId);
  switch (deed.kind) {
    case 'move':
      return board && <Move task={task} to={deed.to} board={board} />;
    case 'stop':
    case 'continue':
      return (
        <Switch
          task={task}
          agent={{id: deed.agentId, running: deed.kind === 'stop'}}
        />
      );
    default:
      return <Asked task={task} which={deed.kind} />;
  }
}

/** Runs once, as it shows. */
function useOnce(act: () => void): void {
  const did = useRef(false);
  useEffect(() => {
    if (did.current) return;
    did.current = true;
    act();
  });
}

function Move({
  task,
  to,
  board,
}: {
  task: BoardTask;
  to: string;
  board: Workflow;
}) {
  const moves = useMoves(task.projectId, board);
  useOnce(() => void moves.move(task, to));
  const error = moves.errorOf(task);
  return (
    <Toast
      toast={error === null ? moves.toast : {id: 'failed', text: error}}
      onClose={() => {
        moves.closeToast();
        moves.forgetError(task.id);
      }}
    />
  );
}

function Switch({
  task,
  agent,
}: {
  task: BoardTask;
  agent: {id: string; running: boolean};
}) {
  const {press, error} = useAgentSwitch(task);
  const [closed, setClosed] = useState(false);
  useOnce(() => void press(agent));
  return (
    <Toast
      toast={error === null || closed ? null : {id: 'failed', text: error}}
      onClose={() => setClosed(true)}
    />
  );
}

function Asked({
  task,
  which,
}: {
  task: BoardTask;
  which: 'cancel' | 'restore' | 'archive' | 'delete';
}) {
  const actions = useTaskActions(task);
  useOnce(() => (which === 'restore' ? actions.restore() : actions.ask(which)));
  return actions.dialogs;
}

function Toast({
  toast,
  onClose,
}: {
  toast: BoardToastValue | null;
  onClose: () => void;
}) {
  return (
    <div className="pointer-events-none fixed bottom-28 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2">
      <BoardToast toast={toast} onClose={onClose} />
    </div>
  );
}
