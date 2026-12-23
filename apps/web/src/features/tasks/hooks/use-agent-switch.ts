// Stopping one of a task's agents, or having it go on: on its card and beside
// the agent on its page.
import {useState} from 'react';
import {type BoardTask, messageOf, type TaskAgent} from '@/lib/api';
import {useStopAndContinue} from '../api/board';

export function useAgentSwitch(task: BoardTask): {
  /** Stops the agent if it runs, else has it go on. */
  press: (agent: Pick<TaskAgent, 'id' | 'running'>) => Promise<void>;
  /** Why it couldn't be stopped or go on, if it couldn't. */
  error: string | null;
} {
  const {stopAgent, continueAgent} = useStopAndContinue(task);
  const [error, setError] = useState<string | null>(null);
  return {
    error,
    press: async ({id: agentId, running}) => {
      setError(null);
      const which = {taskId: task.id, agentId};
      try {
        if (running) await stopAgent.mutateAsync(which);
        else setError(await continueAgent.mutateAsync(which));
      } catch (e) {
        setError(messageOf(e));
      }
    },
  };
}
