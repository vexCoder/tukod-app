import {Avatar, OpenQuestion, Part} from '@tukod/ui';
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
 * A question one of the task's agents asked, to answer: its options, the
 * person's own words, or leaving it for later. One it stopped at is over the
 * thread, several one at a time; one asked before the person wrote something
 * else is where it was asked.
 */
export function AgentQuestion({
  task,
  agents,
  waiting = [],
  shown,
  up,
  onUp,
}: {
  task: BoardTask;
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>;
  /** All that are up here, when more than one can be. */
  waiting?: readonly Question[];
  /** The one that shows. */
  shown: Question;
  up: QuestionUp | null;
  onUp: (up: QuestionUp | null) => void;
}) {
  const answer = useAnswerQuestion(task.id);
  const skip = useSkipQuestion(task.id);
  const box = useRef<HTMLDivElement>(null);
  /** Why an answer was refused, and to which question. */
  const [refusal, setRefusal] = useState<{id: string; why: string} | null>(
    null,
  );
  useEffect(() => {
    if (!up?.goTo || up.id !== shown.id) return;
    box.current?.scrollIntoView({block: 'center', behavior: 'smooth'});
    box.current
      ?.querySelector<HTMLElement>(
        '[role="group"] :is(button, input, [role="checkbox"]), textarea',
      )
      ?.focus({preventScroll: true});
  }, [up, shown.id]);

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
      <Avatar
        kind="agent"
        label={who}
        agent={session?.agent}
        className="relative mt-5 ring-5 ring-app"
      />
      <Part id={waitingPart(shown)}>
        <OpenQuestion
          key={shown.id}
          {...formOf(shown)}
          time={clockOf(shown.createdAt)}
          hint={
            waiting.length > 0
              ? `${who} stopped here and goes on once you answer. A comment talks it over first.`
              : `${who} is told your answer.`
          }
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
          {...(shown.skippedAt === null && {
            onSkip: () =>
              settle(
                skip
                  .mutateAsync({taskId: task.id, number: shown.number})
                  .then(() => onUp(null)),
              ),
          })}
          error={refusal?.id === shown.id ? refusal.why : null}
          className="min-w-0 flex-1 border border-edge bg-raised"
        />
      </Part>
    </div>
  );
}
