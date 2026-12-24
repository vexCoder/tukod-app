import {
  AnsweredQuestion,
  AskQuestion,
  OpenQuestion,
  SlideIn,
  SlideList,
  WaitingQuestion,
} from '@tukod/ui';
import {useState} from 'react';
import {useChats} from '@/api/sessions';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {
  type BoardTask,
  type Chat,
  messageOf,
  type Question,
  type Task,
  type WorkflowAgent,
} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {agentName} from '@/utils/context/who';
import {formOf, givenOf} from '@/utils/questions/questions';
import {useAnswerQuestion, useAskQuestion, useQuestions} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';
import {agentOf} from '../../utils/task/properties';
import {AddAction, AddActions, NothingYet, PlanSection} from './parts';
import {
  answerOf,
  type Asker,
  askerOf,
  inOrder,
  nextNumber,
} from '../../utils/task/questions';

type NamedAgents = ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>;

/**
 * What is still to be decided, by number: open questions to answer, or for an
 * agent's own a way to where it stopped; answered ones folded, each to change;
 * and asking one.
 */
export function Questions({
  task,
  sessions,
  agents,
  onGoTo,
}: {
  task: Task;
  /** Its named agents' sessions, which may have asked. */
  sessions: BoardTask['sessions'];
  /** Its board's named agents, to say whose question waits. */
  agents: NamedAgents;
  /** Goes to where one an agent stopped at is answered, in the Activity. */
  onGoTo: (question: Question) => void;
}) {
  const {data: questions} = useQuestions(task.id);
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
    <PlanSection title="Questions">
      {questions.length === 0 && readOnly && (
        <NothingYet>No questions.</NothingYet>
      )}
      <SlideList>
        {inOrder(questions).map(question => (
          <SlideIn key={question.id}>
            <div data-part={`Q${question.number}`}>
              <QuestionItem
                task={task}
                question={question}
                asker={askerOf(question, [...sessions, ...chats])}
                agents={agents}
                onGoTo={onGoTo}
              />
            </div>
          </SlideIn>
        ))}
        {!asking && (
          <SlideIn key="ask">
            <AddActions always={questions.length === 0}>
              <AddAction onClick={() => setAsking(true)}>
                Ask a question
              </AddAction>
            </AddActions>
          </SlideIn>
        )}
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
    </PlanSection>
  );
}

function QuestionItem({
  task,
  question,
  asker,
  agents,
  onGoTo,
}: {
  task: Task;
  question: Question;
  asker: Asker<Pick<Chat, 'id' | 'agent' | 'agentId'>>;
  agents: NamedAgents;
  onGoTo: (question: Question) => void;
}) {
  const answerQuestion = useAnswerQuestion(task.id);
  const discuss = useChatDock(s => s.discuss);
  const readOnly = useReadOnly();
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Its form is open here: to change its answer, or to answer one skipped. */
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    setRefusal(null);
  };
  if (question.answeredAt !== null && !open) {
    return (
      <AnsweredQuestion
        number={question.number}
        text={question.text}
        {...answerOf(question)}
        {...(!readOnly && {onChange: () => setOpen(true)})}
      />
    );
  }
  // An agent's own is answered where it stopped, in the Activity.
  if (asker.kind === 'agent' && !open && !readOnly) {
    return (
      <WaitingQuestion
        number={question.number}
        text={question.text}
        {...(asker.session && {
          note: `${agentOf(asker.session, agents)} is waiting`,
        })}
        onAnswer={() => {
          if (question.skippedAt !== null) setOpen(true);
          else onGoTo(question);
        }}
      />
    );
  }
  return (
    <OpenQuestion
      {...formOf(question)}
      time={clockOf(question.createdAt)}
      {...(question.answeredAt === null && {hint: heardBy(asker)})}
      onAnswer={given =>
        answerQuestion
          .mutateAsync({
            taskId: task.id,
            number: question.number,
            answer: givenOf(given),
          })
          .then(close, (error: unknown) => setRefusal(messageOf(error)))
      }
      {...(open && {onKeep: close})}
      {...(asker.kind === 'chat' &&
        question.answeredAt === null && {
          onDiscuss: () =>
            discuss(task.projectId, asker.session.id, {
              taskId: task.id,
              number: question.number,
            }),
        })}
      error={refusal}
      disabled={readOnly}
      inPlan
    />
  );
}

/** Who the answer goes to, as its form says it. */
function heardBy(asker: Asker<Pick<Chat, 'agent'>>): string {
  switch (asker.kind) {
    case 'chat':
      return `The answer goes to ${agentName(asker.session.agent)} in the chat`;
    case 'agent':
      return 'The answer goes to the agent that asked';
    case 'person':
      return 'The answer goes to whoever works this task';
  }
}
