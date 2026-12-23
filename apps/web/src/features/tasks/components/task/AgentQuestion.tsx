import {AgentLogo, OpenQuestion, Part} from '@tukod/ui';
import {useEffect, useRef, useState} from 'react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {
  type BoardTask,
  messageOf,
  type Question,
  type WorkflowAgent,
} from '@/lib/api';
import {formOf, givenOf} from '@/utils/questions/questions';
import {useAnswerQuestion, useSkipQuestion} from '../../api/plan';
import {agentOf} from '../../utils/task/properties';
import {type QuestionUp, waitingPart} from '../../utils/task/questions';

/**
 * The question one of the task's agents stopped at, over the work that led to
 * it: its options, the person's own words, or leaving it for later. The agent
 * goes on once it has its answer. Several wait one at a time.
 */
export function AgentQuestion({
  task,
  agents,
  waiting,
  shown,
  up,
  onUp,
}: {
  task: BoardTask;
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>;
  waiting: readonly Question[];
  /** The one of those that shows. */
  shown: Question;
  up: QuestionUp | null;
  onUp: (up: QuestionUp) => void;
}) {
  const answer = useAnswerQuestion(task.id);
  const skip = useSkipQuestion(task.id);
  const box = useRef<HTMLDivElement>(null);
  /** Why an answer was refused, and to which question. */
  const [refusal, setRefusal] = useState<{id: string; why: string} | null>(
    null,
  );
  useEffect(() => {
    if (!up?.goTo) return;
    box.current?.scrollIntoView({block: 'center', behavior: 'smooth'});
    box.current
      ?.querySelector<HTMLElement>(
        '[role="group"] :is(button, input, [role="checkbox"]), textarea',
      )
      ?.focus({preventScroll: true});
  }, [up]);

  const session = task.sessions.find(s => s.id === shown.sessionId);
  const who = session ? agentOf(session, agents) : 'The agent that asked';
  const at = waiting.indexOf(shown);
  const before = waiting[at - 1];
  const after = waiting[at + 1];
  const settle = (doing: Promise<unknown>) =>
    doing.then(
      () => setRefusal(null),
      (error: unknown) => setRefusal({id: shown.id, why: messageOf(error)}),
    );
  return (
    <div ref={box} className="flex gap-10">
      <span className="flex h-44 w-26 shrink-0 items-center justify-center">
        <AgentLogo agent={session?.agent} />
      </span>
      <Part id={waitingPart(shown)}>
        <OpenQuestion
          key={shown.id}
          {...formOf(shown)}
          time={clockOf(shown.createdAt)}
          hint={`${who} stopped here and goes on once you answer. A comment talks it over first.`}
          {...(waiting.length > 1 && {
            steps: {
              about: `${who} asks`,
              at: at + 1,
              of: waiting.length,
              ...(before && {
                onBack: () => onUp({id: before.id, goTo: false}),
              }),
              ...(after && {onNext: () => onUp({id: after.id, goTo: false})}),
            },
          })}
          onAnswer={given =>
            settle(
              answer.mutateAsync({
                taskId: task.id,
                number: shown.number,
                answer: givenOf(given),
              }),
            )
          }
          onSkip={() =>
            settle(skip.mutateAsync({taskId: task.id, number: shown.number}))
          }
          error={refusal?.id === shown.id ? refusal.why : null}
          className="min-w-0 flex-1 bg-raised"
        />
      </Part>
    </div>
  );
}
