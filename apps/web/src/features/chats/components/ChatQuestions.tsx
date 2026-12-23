import {OpenQuestion} from '@tukod/ui';
import {useState} from 'react';
import {type ChatQuestion, messageOf} from '@/lib/api';
import {type ChatOwner, ownerKey, useChatDock} from '@/stores/chat-dock';
import {formOf, givenOf} from '@/utils/questions/questions';
import {useAnswerInChat, useSkipQuestion} from '../api/questions';
import {
  nextAfter,
  type QuestionCard,
  type QuestionRef,
} from '../utils/questions';

/**
 * What a chat asked, over its message box, one question at a time: its
 * options, the person's own words, or leaving it for later. Answering brings
 * the next. The chat hears them together once none waits; until then each
 * can be changed, and talked about in the box under it.
 */
export function ChatQuestions({
  projectId,
  questions,
  card,
}: {
  projectId: ChatOwner;
  questions: readonly ChatQuestion[];
  card: QuestionCard;
}) {
  const answer = useAnswerInChat();
  const skip = useSkipQuestion();
  const goTo = useGoTo(projectId);
  /** Why an answer was refused, and to which question. */
  const [refusal, setRefusal] = useState<{id: string; why: string} | null>(
    null,
  );
  const {shown, about, at, of, before, after} = card;
  const ref = {taskId: shown.taskId, number: shown.number};
  const next = nextAfter(questions, ref);
  const settle = (doing: Promise<unknown>) =>
    doing.then(
      () => {
        setRefusal(null);
        goTo(next);
      },
      (error: unknown) => setRefusal({id: shown.id, why: messageOf(error)}),
    );
  return (
    <div
      role="group"
      aria-label="Questions"
      className="max-h-[60%] shrink-0 overflow-y-auto border-t border-line"
    >
      <OpenQuestion
        key={shown.id}
        {...formOf(shown)}
        hint="Type below to talk about it first"
        steps={{
          about,
          at,
          of,
          ...(before && {onBack: () => goTo(before)}),
          ...(after && {onNext: () => goTo(after)}),
        }}
        onAnswer={given =>
          settle(
            answer.mutateAsync({
              ...ref,
              answer: givenOf(given),
              together: true,
            }),
          )
        }
        {...(shown.answeredAt === null
          ? {onSkip: () => settle(skip.mutateAsync(ref))}
          : {onKeep: () => goTo(next)})}
        error={refusal?.id === shown.id ? refusal.why : null}
      />
    </div>
  );
}

/** Brings a question up, or with none, the first that waits. */
function useGoTo(projectId: ChatOwner) {
  const bringUp = useChatDock(s => s.bringUp);
  return (question: QuestionRef | undefined) => bringUp(projectId, question);
}

/** The question picked in the project's chat, if one is. */
export function usePickedQuestion(projectId: ChatOwner) {
  return useChatDock(s => s.discussing[ownerKey(projectId)]);
}
