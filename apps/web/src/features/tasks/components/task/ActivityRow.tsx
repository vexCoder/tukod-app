import {
  AgentSwitch,
  GivenAnswers,
  Markdown,
  Message,
  Part,
  Pictures,
  TaggedText,
  ThreadRow,
} from '@tukod/ui';
import type {ReactNode} from 'react';
import {
  ActivityLineView,
  type Answer,
  AskedOpen,
  clockOf,
  FeedMessage,
  ThinkingLine,
} from '@/components/chat-feed/ChatFeed';
import type {Question} from '@/lib/api';
import {sourceOf} from '@/utils/pictures/pictures';
import type {ActivityEntry} from '../../utils/task/activity';
import type {Row} from '../../utils/task/rows';
import {SentLine, StoryLine} from './StoryLine';

export interface ActivityRowProps {
  row: Row;
  /** The coding agent a session runs on, for its logo. */
  agentIdOf: (sessionId: string) => string | undefined;
  /** Answers what an agent asks to run. */
  onAnswer: Answer;
  /** Has the agent whose stop this row says go on, if it still can. */
  onContinue?: (() => unknown) | undefined;
  /** The question's card in place of its row, while it is being answered. */
  answering?: ReactNode;
  /** Opens the question to answer it where it is. */
  onOpen: (question: Question) => void;
}

/** Your comment, or changes asked for. */
function Said({said}: {said: Extract<ActivityEntry, {kind: 'said'}>}) {
  return (
    <Message
      kind={said.mine ? 'you' : 'board'}
      author={said.author}
      {...(said.asks && {about: 'asked for changes'})}
      time={clockOf(said.at)}
      {...(!said.mine && {markdown: said.text})}
    >
      {said.answers ? (
        <GivenAnswers answers={said.answers} />
      ) : said.mine ? (
        said.text !== '' && (
          <p className="whitespace-pre-wrap">
            <TaggedText text={said.text} />
          </p>
        )
      ) : (
        <Markdown text={said.text} />
      )}
      {said.images && (
        <Pictures sources={said.images.map(sourceOf)} className="mt-6" />
      )}
    </Message>
  );
}

/** One thing in a task's activity: a card for what was said, a line for what was done. */
export function ActivityRow({
  row: {id, of},
  agentIdOf,
  onAnswer,
  onContinue,
  answering,
  onOpen,
}: ActivityRowProps) {
  const card = (children: ReactNode) => (
    <ThreadRow id={id} kind="card">
      {children}
    </ThreadRow>
  );
  const line = (children: ReactNode) => (
    <ThreadRow id={id} kind="line">
      {children}
    </ThreadRow>
  );
  switch (of.kind) {
    case 'said':
      return card(
        <Part id={id}>
          <Said said={of} />
        </Part>,
      );
    case 'message':
      return card(
        <FeedMessage
          item={of.item}
          agent={of.author}
          agentId={agentIdOf(of.sessionId)}
        />,
      );
    case 'sent':
      return line(
        <Part id={id}>
          <SentLine sent={of} />
        </Part>,
      );
    case 'event':
      return line(
        <Part id={id}>
          <StoryLine
            event={of.event}
            at={of.at}
            action={
              onContinue &&
              'agent' in of.event && (
                <AgentSwitch
                  name={of.event.agent}
                  running={false}
                  onClick={onContinue}
                />
              )
            }
          />
        </Part>,
      );
    case 'thinking':
      return line(<ThinkingLine item={of.item} />);
    case 'line': {
      const view = <ActivityLineView line={of.line} onAnswer={onAnswer} />;
      // It asks in a box of its own.
      return of.line.kind === 'permission' && of.line.answer === null
        ? card(view)
        : line(view);
    }
    case 'open':
      return answering
        ? card(answering)
        : line(
            <Part id={id}>
              <AskedOpen
                number={of.question.number}
                question={of.question.text}
                time={clockOf(of.at)}
                onAnswer={() => onOpen(of.question)}
              />
            </Part>,
          );
  }
}
