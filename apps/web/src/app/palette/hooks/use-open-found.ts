import {useNavigate} from '@tanstack/react-router';
import {useOpenChat} from '@/hooks/use-open-chat';
import type {Found} from '@/lib/api';
import {useAsks} from '@/stores/asks';
import type {PlanTab} from '@/features/tasks/utils/task/tabs';

/** The part of a task's plan each kind is under. */
const TABS: Partial<Record<Found['kind'], PlanTab>> = {
  question: 'questions',
  goal: 'goals',
  milestone: 'items',
  test_case: 'tests',
};

/** The page of a project each kind is on. */
const PAGES = {
  fact: '/projects/$projectId/facts',
  label: '/projects/$projectId/labels',
  env: '/projects/$projectId/env',
  file: '/projects/$projectId/files',
} as const;

/**
 * Goes to something found: a task or its part on the task's page, an open
 * question up to be answered, what was said where it was said, a fact and a
 * workflow's agent open, and the rest on their page. `words` are what found it.
 */
export function useOpenFound(): (found: Found, words?: string) => void {
  const navigate = useNavigate();
  const openChat = useOpenChat();
  const {ask} = useAsks.getState();
  return ({kind, id, ...found}, words = '') => {
    const projectId = found.project?.id;
    const workflowId = found.workflow?.id;
    if (found.task && projectId !== undefined) {
      const taskId = found.task.id;
      if (kind === 'work_item' && found.number !== null) {
        void navigate({
          to: '/projects/$projectId/tasks/$taskId/items/$number',
          params: {projectId, taskId, number: found.number},
        });
        return;
      }
      if (kind === 'question' && found.status === 'open') {
        ask({what: 'answer', of: taskId, id});
      }
      if (kind === 'activity') {
        ask({what: 'show-said', of: taskId, id, text: words});
      }
      const tab = TABS[kind];
      void navigate({
        to: '/projects/$projectId/tasks/$taskId',
        params: {projectId, taskId},
        search: tab ? {tab} : {},
      });
      return;
    }
    if (kind === 'chat' && found.sessionId !== null) {
      ask({what: 'show-said', of: found.sessionId, id, text: words});
      openChat(projectId ?? null, found.sessionId);
      return;
    }
    if (workflowId !== undefined) {
      if (kind === 'agent') ask({what: 'edit-agent', of: workflowId, id});
      void navigate({to: '/workflows/$workflowId', params: {workflowId}});
      return;
    }
    if (projectId === undefined) return;
    if (kind === 'fact') ask({what: 'edit-fact', of: projectId, id});
    void navigate({
      to:
        kind in PAGES
          ? PAGES[kind as keyof typeof PAGES]
          : '/projects/$projectId',
      params: {projectId},
    });
  };
}
