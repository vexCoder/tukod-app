import {Composer, OpenQuestion, Select} from '@tukod/ui';
import {useRef, useState} from 'react';
import {
  type SessionFeed,
  useAnswerPermission,
  useStopSession,
} from '@/api/sessions';
import {ChatFeed, clockOf} from '@/components/chat-feed/ChatFeed';
import {
  type BoardWorkItem,
  type Column,
  messageOf,
  type SessionStatus,
  type Task,
} from '@/lib/api';
import {feedOf} from '@/utils/session-feed/feed';
import {useAnswerQuestion, useCommentOnWorkItem} from '../../api/work-items';
import {useFollowBottom} from '../../hooks/use-follow-bottom';
import {useReadOnly} from '../../hooks/read-only';
import {AGENT} from '../../utils/board/board';
import {openQuestionsOf} from '../../utils/board/one-line';
import {logsOf, storyOf} from '../../utils/board/story';
import {withoutAsks} from '../../utils/work-item/asks';
import {sessionName} from '../../utils/work-item/properties';

/** Every session, in the session picker. */
const ALL = 'all';

export interface CommentsProps {
  task: Task;
  item: BoardWorkItem;
  columns: readonly Column[];
  /** What each of its sessions' streams has told so far. */
  feeds: Readonly<Record<string, SessionFeed>>;
}

/** What the work item's agents most need the person for: waiting on them, else working. */
function statusOf(item: BoardWorkItem): SessionStatus {
  if (item.sessions.some(s => s.status === 'waiting')) return 'waiting';
  return item.sessions.some(s => s.status === 'working') ? 'working' : 'idle';
}

/**
 * Its sessions as comments: what its agents were told and said, what they
 * did, and what the board did, as one story; its open questions; and a box
 * to comment to the agent working on it now.
 */
export function Comments({task, item, columns, feeds}: CommentsProps) {
  const comment = useCommentOnWorkItem(task);
  const stop = useStopSession();
  const answerPermission = useAnswerPermission();
  const answerQuestion = useAnswerQuestion(task.id);
  const readOnly = useReadOnly();
  const [shown, setShown] = useState(ALL);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  useFollowBottom(thread);

  const sessions =
    shown === ALL ? item.sessions : item.sessions.filter(s => s.id === shown);
  const story = storyOf(logsOf({sessions}, feeds));
  const questions = openQuestionsOf(storyOf(logsOf(item, feeds)).events);
  const current =
    item.sessions.find(s => s.status !== 'idle') ?? item.sessions.at(-1);
  const who = `${AGENT} on W${item.number}`;
  const fail = (e: unknown) => setError(messageOf(e));

  /** The session that asked to run the tool call, to answer it. */
  const askerOf = (toolCallId: string) =>
    item.sessions.find(s =>
      feeds[s.id]?.events.some(
        e =>
          e.type === 'permission_asked' &&
          (e.data as {toolCallId?: unknown} | null)?.toolCallId === toolCallId,
      ),
    );

  return (
    <section aria-label="Comments" className="flex flex-col gap-10">
      <div className="flex items-end gap-8">
        <h2 className="text-body font-semibold text-fg-soft">Comments</h2>
        <span className="flex-1" />
        {item.sessions.length > 1 && (
          <Select
            quiet
            label="Sessions"
            options={[
              {value: ALL, label: 'All sessions'},
              ...item.sessions.map(s => ({
                value: s.id,
                label: sessionName(s, columns),
              })),
            ]}
            value={shown}
            onValueChange={setShown}
          />
        )}
      </div>
      <div
        ref={thread}
        role="log"
        aria-label="Thread"
        className="flex flex-col gap-12 pt-6"
      >
        {story.events.length === 0 && !story.draft ? (
          <p className="text-small text-faint">
            Nothing yet: what its agents do shows here once one starts on it.
          </p>
        ) : (
          <ChatFeed
            // A cancelled task's agents are stopped: what they asked to run
            // and never heard back on isn't shown.
            items={
              readOnly
                ? withoutAsks(feedOf(story.events, story.draft))
                : feedOf(story.events, story.draft)
            }
            workItem={item.number}
            onAnswer={(toolCallId, decision) => {
              const asker = askerOf(toolCallId);
              if (!asker) return;
              return answerPermission
                .mutateAsync({sessionId: asker.id, toolCallId, decision})
                .catch(fail);
            }}
          />
        )}
        {questions.map(question => (
          <OpenQuestion
            key={question.number}
            number={question.number}
            text={question.text}
            multiple={question.multiple}
            options={question.options.map(o => ({
              label: o.label,
              ...(o.description !== null && {description: o.description}),
            }))}
            askedBy={who}
            time={clockOf(question.at)}
            answersTo={who}
            disabled={readOnly}
            onAnswer={({chosen, words}) =>
              answerQuestion
                .mutateAsync({
                  taskId: task.id,
                  number: question.number,
                  answer: {
                    ...(chosen.length > 0 && {options: chosen}),
                    ...(words !== '' && {text: words}),
                  },
                })
                .catch(fail)
            }
          />
        ))}
      </div>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      {readOnly ? (
        <p className="text-small text-faint">
          Its agents are stopped. Restore the task to comment.
        </p>
      ) : (
        // A comment always stops the turn and goes next.
        <Composer
          boxed
          interrupts
          status={statusOf(item)}
          value={text}
          onValueChange={setText}
          placeholder={`Leave a comment for ${AGENT}…`}
          workingHint="a comment stops its turn and goes next"
          onSend={async said => {
            setError(null);
            try {
              await comment.mutateAsync({
                taskId: task.id,
                number: item.number,
                text: said,
              });
            } catch (e) {
              fail(e);
            }
          }}
          onStop={() =>
            current && stop.mutateAsync({sessionId: current.id}).catch(fail)
          }
        />
      )}
    </section>
  );
}
