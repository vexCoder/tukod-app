import {Activity, Markdown, Message, Pictures} from '@tukod/ui';
import {Fragment, type ReactNode} from 'react';
import {
  type Answer,
  clockOf,
  FeedLines,
  FeedMessage,
  isLines,
} from '@/components/chat-feed/ChatFeed';
import {sourceOf} from '@/utils/pictures/pictures';
import {feedOf} from '@/utils/session-feed/feed';
import {shownFeed} from '@/utils/session-feed/runs';
import type {ActivityEntry} from '../../utils/task/activity';
import {withoutAsks} from '../../utils/task/asks';
import type {Step} from '../../utils/task/steps';
import {SentLine, StoryLine} from './StoryLine';

interface StepProps {
  step: Step;
  /** The coding agent a session runs on, for its logo. */
  agentIdOf: (sessionId: string) => string | undefined;
  readOnly: boolean;
  onAnswer: Answer;
}

/** One thing drawn in a step: a message, or lines that join those around them on a rail. */
interface Drawn {
  id: string;
  lines: boolean;
  node: ReactNode;
}

/** Your comment, or changes asked for. */
function Said({said}: {said: Extract<ActivityEntry, {kind: 'said'}>}) {
  return (
    <Message
      kind={said.mine ? 'you' : 'board'}
      author={said.author}
      inThread
      {...(said.asks && {about: 'asked for changes'})}
      time={clockOf(said.at)}
      {...(!said.mine && {markdown: said.text})}
    >
      {said.mine ? (
        said.text !== '' && <p className="whitespace-pre-wrap">{said.text}</p>
      ) : (
        <Markdown text={said.text} />
      )}
      {said.images && (
        <Pictures sources={said.images.map(sourceOf)} className="mt-6" />
      )}
    </Message>
  );
}

/**
 * What each kind of entry is drawn as. An agent's stretch is as many as the
 * chat would draw of it; what happened to the task is a line, see StoryLine.
 */
function drawnOf(
  entry: ActivityEntry,
  {agentIdOf, readOnly, onAnswer}: Omit<StepProps, 'step'>,
): Drawn[] {
  const {id} = entry;
  switch (entry.kind) {
    case 'said':
      return [{id, lines: false, node: <Said said={entry} />}];
    case 'sent':
      return [{id, lines: true, node: <SentLine sent={entry} />}];
    case 'event':
      return [
        {
          id,
          lines: true,
          node: <StoryLine event={entry.event} at={entry.at} />,
        },
      ];
    case 'agent': {
      const items = feedOf(entry.events, entry.draft);
      // What a stopped agent asked to run and never heard back on isn't shown.
      return shownFeed(readOnly ? withoutAsks(items) : items).map(item => ({
        id: `${id} ${item.id}`,
        lines: isLines(item),
        node: isLines(item) ? (
          <FeedLines item={item} onAnswer={onAnswer} />
        ) : (
          <FeedMessage
            item={item}
            agent={entry.author}
            agentId={agentIdOf(entry.sessionId)}
          />
        ),
      }));
    }
  }
}

/** A step of the task's activity, top to bottom, its lines in a row on one rail. */
export function ActivityStep({step, ...how}: StepProps) {
  const blocks: Drawn[][] = [];
  for (const drawn of step.entries.flatMap(entry => drawnOf(entry, how))) {
    const last = blocks.at(-1);
    if (drawn.lines && last?.[0]!.lines) last.push(drawn);
    else blocks.push([drawn]);
  }
  return (
    <div data-step={step.id} className="flex flex-col gap-12">
      {blocks.map(block => {
        const [first] = block;
        const nodes = block.map(({id, node}) => (
          <Fragment key={id}>{node}</Fragment>
        ));
        return first!.lines ? (
          <Activity key={first!.id}>{nodes}</Activity>
        ) : (
          <Fragment key={first!.id}>{nodes}</Fragment>
        );
      })}
    </div>
  );
}
