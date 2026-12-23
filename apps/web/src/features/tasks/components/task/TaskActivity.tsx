import {
  AgentLogo,
  cn,
  Composer,
  HeldOpen,
  NewAbove,
  prefersReducedMotion,
  SearchBar,
} from '@tukod/ui';
import {useRef, useState} from 'react';
import {type SessionFeed, useAnswerPermission, useChats} from '@/api/sessions';
import {usePictureDraft} from '@/hooks/use-picture-draft';
import {useSearch} from '@/hooks/use-search';
import {type BoardTask, messageOf, type WorkflowAgent} from '@/lib/api';
import {agentName} from '@/utils/context/who';
import {useAnswerer, useCommentOnTask, useTaskEvents} from '../../api/activity';
import {useQuestions} from '../../api/plan';
import {useLockedBy} from '../../hooks/read-only';
import {useNews} from '../../hooks/use-news';
import {activityOf, mergedEvents} from '../../utils/task/activity';
import {interruptedBy} from '../../utils/task/comment';
import {agentOf} from '../../utils/task/properties';
import {type QuestionUp, upOf, waitingFrom} from '../../utils/task/questions';
import {partsOfQuestion, partsOfSteps} from '../../utils/task/search';
import {stepsOf} from '../../utils/task/steps';
import {ActivityStep} from './ActivitySteps';
import {AgentQuestion} from './AgentQuestion';

export interface TaskActivityProps {
  task: BoardTask;
  /** Its board's named agents, to name each session's, and their coding agents. */
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name' | 'agent'>>;
  /** What each of its sessions' streams has told so far. */
  feeds: Readonly<Record<string, SessionFeed>>;
  /** Which of its agents' questions is up; the first when none is picked. */
  up: QuestionUp | null;
  onUp: (up: QuestionUp) => void;
}

/** What the comment box says: who will answer, and how to ask another. */
function placeholderFor(answerer: string | null | undefined): string {
  if (answerer === undefined) return 'Leave a comment…';
  return answerer === null
    ? 'Leave a comment… The workflow has no agent to answer it'
    : `Leave a comment: ${answerer} will answer. @name another agent to ask them…`;
}

/**
 * The task's activity, in the chat's style: what was said to its agents and
 * by whom (your comments as You, what the workflow sent as a line), each
 * named agent's work as itself, like `Build · Claude Code`, its moves and
 * its work items on the rail. A box to comment, which says who answers; under
 * it the question an agent stopped at, if one waits, then its steps, the
 * newest on top.
 */
export function TaskActivity({
  task,
  agents,
  feeds,
  up,
  onUp,
}: TaskActivityProps) {
  const {data: listed} = useTaskEvents(task.id);
  const {data: questions} = useQuestions(task.id);
  const {data: chats} = useChats(task.projectId);
  const comment = useCommentOnTask(task.id);
  const answerer = useAnswerer(task.id);
  const answerPermission = useAnswerPermission();
  const locked = useLockedBy();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const draft = usePictureDraft(task.id, setError);
  const section = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  const events = mergedEvents(
    listed,
    task.sessions.map(s => ({
      sessionId: s.id,
      author: agentOf(s, agents),
      events: feeds[s.id]?.events ?? [],
      draft: feeds[s.id]?.draft ?? null,
    })),
  );
  const agentIdOf = (sessionId: string) => {
    const session = task.sessions.find(s => s.id === sessionId);
    if (session) return session.agent;
    // A cleared session is no longer the task's: its named agent's coding agent names it.
    const author = events.find(e => e.sessionId === sessionId)?.author;
    return agents.find(a => a.name === author)?.agent;
  };
  const profileOf = (sessionId: string) => {
    const id = agentIdOf(sessionId);
    return id === undefined ? null : agentName(id);
  };
  const drafting = task.sessions.find(
    s => s.status !== 'idle' && feeds[s.id]?.draft,
  );
  const steps = stepsOf(
    activityOf(events, {
      profileOf,
      draft: drafting
        ? {
            sessionId: drafting.id,
            author: agentOf(drafting, agents),
            chunk: feeds[drafting.id]!.draft!,
          }
        : null,
    }),
  );
  const waiting =
    locked === null ? waitingFrom(questions, [...task.sessions, ...chats]) : [];
  const asked = upOf(waiting, up);
  const now = {readOnly: locked !== null, questions, waiting};
  const news = useNews(thread, steps);
  const search = useSearch({
    // All of the task's page is its activity's to search.
    area: () => section.current?.closest('main') ?? null,
    drawn: thread,
    partsOf: words => [
      ...(asked ? partsOfQuestion(asked) : []),
      ...partsOfSteps(steps, words, now),
    ],
    newest: 'first',
    first: true,
    onOpen: () => {
      const page = section.current?.closest('main');
      if (!section.current || !page) return;
      const {top} = section.current.getBoundingClientRect();
      // Further down it is in view already, over what is read.
      if (top > page.getBoundingClientRect().top) {
        section.current.scrollIntoView();
      }
    },
  });
  const cuts = interruptedBy(text, task.agents, answerer);
  const fail = (e: unknown) => setError(messageOf(e));

  /** The session that asked to run the tool call, to answer it. */
  const askerOf = (toolCallId: string) =>
    events.find(
      e =>
        e.type === 'permission_asked' &&
        (e.data as {toolCallId?: unknown} | null)?.toolCallId === toolCallId,
    )?.sessionId;

  return (
    <section
      ref={section}
      aria-label="Activity"
      className="flex scroll-mt-14 flex-col gap-10"
    >
      <h2 className="text-body font-semibold text-fg-soft">Activity</h2>
      {/* They stay in view over what is read. */}
      <div
        className={cn(
          'sticky top-14 z-10 flex flex-col items-center',
          search.open ? 'h-38' : '-mb-10 h-0',
        )}
      >
        {search.open && (
          <SearchBar
            label="Search the activity"
            className="w-full shrink-0"
            {...search.open.bar}
          />
        )}
        {news > 0 && (
          <div className="pt-8">
            <NewAbove
              count={news}
              onClick={() =>
                section.current?.scrollIntoView({
                  behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                })
              }
            />
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      {locked === 'cancelled' ? (
        <p className="text-small text-faint">
          Its agents are stopped. Restore the task to comment.
        </p>
      ) : locked !== null ? (
        <p className="text-small text-faint">
          The task is archived: its folder is gone.
        </p>
      ) : (
        // A comment goes in at once: an agent on a turn is interrupted for it.
        <Composer
          boxed
          interrupts
          status={cuts.status}
          value={text}
          onValueChange={setText}
          placeholder={placeholderFor(answerer)}
          mentions={agents.map(({id, name, agent}) => ({
            id,
            name,
            icon: <AgentLogo agent={agent} />,
            ...(task.agents.some(a => a.id === id && a.running) && {
              note: 'Running',
            }),
          }))}
          workingHint={cuts.hint}
          files={draft.files}
          onRemoveFile={draft.remove}
          onAddFiles={files => {
            setError(null);
            void draft.add(files);
          }}
          onSend={async said => {
            setError(null);
            const images = draft.pictures;
            try {
              await comment.mutateAsync({
                taskId: task.id,
                text: said,
                ...(images.length > 0 && {images}),
              });
              draft.clear();
            } catch (e) {
              fail(e);
              // Not sent: it stays in the box.
              throw e;
            }
          }}
        />
      )}
      <div
        ref={thread}
        role="log"
        aria-label="Thread"
        className="flex flex-col gap-32 pt-14"
      >
        {asked && (
          <AgentQuestion
            task={task}
            agents={agents}
            waiting={waiting}
            shown={asked}
            up={up}
            onUp={onUp}
          />
        )}
        {steps.length === 0 && !asked ? (
          <p className="text-small text-faint">
            Nothing yet: what its agents do shows here once one starts on it.
          </p>
        ) : (
          <HeldOpen value={search.held}>
            {steps.map(step => (
              <ActivityStep
                key={step.id}
                step={step}
                agentIdOf={agentIdOf}
                now={now}
                onAnswer={(toolCallId, decision) => {
                  const sessionId = askerOf(toolCallId);
                  if (!sessionId) return;
                  return answerPermission
                    .mutateAsync({sessionId, toolCallId, decision})
                    .catch(fail);
                }}
              />
            ))}
          </HeldOpen>
        )}
      </div>
    </section>
  );
}
