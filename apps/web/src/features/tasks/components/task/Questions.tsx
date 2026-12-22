import {
  AnsweredQuestion,
  AskQuestion,
  OpenQuestion,
  OverviewSection,
  type QuestionAnswer,
  SlideIn,
  SlideList,
} from '@tukod/ui';
import {useState} from 'react';
import {useChats} from '@/api/sessions';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {type BoardTask, messageOf, type Question, type Task} from '@/lib/api';
import {
  useAnswerQuestion,
  useAskQuestion,
  useQuestions,
  useWorkItems,
} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';
import {
  answerOf,
  askerOf,
  inOrder,
  nextNumber,
  questionsMeta,
} from '../../utils/task/questions';

/** What is still to be decided: open questions to answer, answered ones folded, and asking one. */
export function Questions({
  task,
  sessions,
}: {
  task: Task;
  /** Its named agents' sessions, which may have asked. */
  sessions: BoardTask['sessions'];
}) {
  const {data: questions} = useQuestions(task.id);
  const {data: items} = useWorkItems(task.id);
  const {data: chats} = useChats(task.projectId);
  const ask = useAskQuestion(task.id);
  const readOnly = useReadOnly();
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const close = () => {
    setAsking(false);
    setRefusal(null);
  };
  return (
    <OverviewSection
      title="Questions"
      count={questionsMeta(questions)}
      onAdd={readOnly ? undefined : () => setAsking(true)}
      addOnHover
    >
      <SlideList>
        {inOrder(questions).map(question => (
          <SlideIn key={question.id} className="flex flex-col gap-6">
            <QuestionItem
              task={task}
              question={question}
              {...askerOf(question, items, [...sessions, ...chats])}
            />
          </SlideIn>
        ))}
        {asking && (
          <SlideIn key="asking" className="flex flex-col gap-6">
            <AskQuestion
              number={nextNumber(questions)}
              onAsk={({text, options, multiple}) =>
                ask
                  .mutateAsync({taskId: task.id, text, options, multiple})
                  .then(close, (error: unknown) => setRefusal(messageOf(error)))
              }
              onCancel={close}
              error={refusal}
            />
          </SlideIn>
        )}
      </SlideList>
    </OverviewSection>
  );
}

function QuestionItem({
  task,
  question,
  askedBy,
  answersTo,
}: {
  task: Task;
  question: Question;
  askedBy: string;
  answersTo: string;
}) {
  const answerQuestion = useAnswerQuestion(task.id);
  const readOnly = useReadOnly();
  const [refusal, setRefusal] = useState<string | null>(null);
  if (question.answeredAt !== null) {
    // React Bits: Animated Content — the answered question folds into its
    // one-line row here, rather than swapping at once.
    return (
      <AnsweredQuestion
        number={question.number}
        text={question.text}
        askedBy={askedBy}
        {...answerOf(question)}
      />
    );
  }
  const answer = ({chosen, words}: QuestionAnswer) =>
    answerQuestion
      .mutateAsync({
        taskId: task.id,
        number: question.number,
        answer: {
          ...(chosen.length > 0 && {options: chosen}),
          ...(words !== '' && {text: words}),
        },
      })
      .then(
        () => setRefusal(null),
        (error: unknown) => setRefusal(messageOf(error)),
      );
  return (
    // React Bits: Click Spark — square sparks on Answer as it is pressed.
    <OpenQuestion
      number={question.number}
      text={question.text}
      multiple={question.multiple}
      options={question.options.map(option => ({
        label: option.label,
        ...(option.description !== null && {
          description: option.description,
        }),
      }))}
      askedBy={askedBy}
      time={clockOf(question.createdAt)}
      answersTo={answersTo}
      onAnswer={answer}
      error={refusal}
      disabled={readOnly}
    />
  );
}
