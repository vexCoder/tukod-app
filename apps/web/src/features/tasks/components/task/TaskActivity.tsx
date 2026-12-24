import {
  AgentLogo,
  cn,
  Composer,
  HeldOpen,
  NewAbove,
  prefersReducedMotion,
  SearchBar,
  Segmented,
  Thread,
} from '@tukod/ui';
import {useRef, useState} from 'react';
import {type SessionFeed, useAnswerPermission, useChats} from '@/api/sessions';
import {useFileDraft} from '@/hooks/use-file-draft';
import {useSearch} from '@/hooks/use-search';
import {useShowSaid} from '@/hooks/use-show-said';
import {type BoardTask, messageOf, type WorkflowAgent} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {type ActivityView, usePlaces} from '@/stores/places';
import {agentName} from '@/utils/context/who';
import {useAnswerer, useCommentOnTask, useTaskEvents} from '../../api/activity';
import {useQuestions} from '../../api/plan';
import {useLockedBy} from '../../hooks/read-only';
import {useAgentSwitch} from '../../hooks/use-agent-switch';
import {useNews} from '../../hooks/use-news';
import {
  activityOf,
  lastWrote,
  mergedEvents,
  type StoryEvent,
} from '../../utils/task/activity';
import {interruptedBy} from '../../utils/task/comment';
import {agentOf} from '../../utils/task/properties';
import {
  type QuestionUp,
  stillUp,
  upOf,
  waitingFrom,
} from '../../utils/task/questions';
import {inView, type Row, rowsOf} from '../../utils/task/rows';
import {partsOfQuestion, partsOfRows} from '../../utils/task/search';
import {ActivityRow} from './ActivityRow';
import {AgentQuestion} from './AgentQuestion';

export interface TaskActivityProps {
  task: BoardTask;
  /** Its board's named agents, to name each session's, and their coding agents. */
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name' | 'agent'>>;
  /** What each of its sessions' streams has told so far. */
  feeds: Readonly<Record<string, SessionFeed>>;
  /** Which of its agents' questions is up; the first when none is picked. */
  up: QuestionUp | null;
  onUp: (up: QuestionUp | null) => void;
}

const VIEWS: ReadonlyArray<{value: ActivityView; label: string}> = [
  {value: 'all', label: 'All'},
  {value: 'comments', label: 'Comments'},
  {value: 'work', label: 'Work'},
];

/** Whether a row says an agent stopped, before it was through. */
const stopsAgent = (
  of: Row['of'],
): of is Extract<Row['of'], {kind: 'event'}> & {
  event: Extract<StoryEvent, {type: 'stuck' | 'loop' | 'paused'}>;
} =>
  of.kind === 'event' &&
  (of.event.type === 'stuck' ||
    of.event.type === 'loop' ||
    of.event.type === 'paused');

/** What the comment box says: who will answer, and how to ask another. */
function placeholderFor(answerer: string | null | undefined): string {
  if (answerer === undefined) return 'Leave a comment…';
  return answerer === null
    ? 'Leave a comment… The workflow has no agent to answer it'
    : `Leave a comment: ${answerer} will answer. @name another agent to ask them…`;
}

/**
 * The task's activity: everything said and done on it, one by one, the newest
 * on top, joined by one line. What was said is a card, yours as You and an
 * agent's as itself, like `Build · Claude Code`; the rest are lines. It shows
 * all of it, only what was said, or only what was done. Over it a box to
 * comment, which says who answers, and the question an agent stopped at.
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
  const draft = useFileDraft(task.id, setError);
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
  const view = usePlaces(s => s.activityView);
  const setView = usePlaces(s => s.setActivityView);
  const waiting =
    locked === null
      ? stillUp(
          waitingFrom(questions, [...task.sessions, ...chats]),
          lastWrote(events),
        )
      : [];
  const asked = upOf(waiting, up);
  // One that waits in the thread is open there while it is being answered.
  const answering = waiting.some(q => q.id === up?.id)
    ? undefined
    : questions.find(q => q.id === up?.id && q.answeredAt === null);
  const everything = rowsOf(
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
    {readOnly: locked !== null, questions, waiting},
    new Set(task.sessions.filter(s => s.status !== 'idle').map(s => s.id)),
  );
  const rows = inView(everything, view);
  const news = useNews(thread, rows);
  const agentSwitch = useAgentSwitch(task);
  const search = useSearch({
    // All of the task's page is its activity's to search.
    area: () => section.current?.closest('main') ?? null,
    drawn: thread,
    partsOf: words => [
      ...(asked ? partsOfQuestion(asked) : []),
      ...partsOfRows(rows, words, answering),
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
  // What was said shows among all of it, whatever was picked to show.
  useShowSaid(task.id, thread, id => {
    if (!rows.some(row => row.id === id)) setView('all');
  });
  useAsked('comment', task.id, () =>
    section.current?.querySelector('textarea')?.focus(),
  );
  const cuts = interruptedBy(text, task.agents, answerer);
  const fail = (e: unknown) => setError(messageOf(e));

  /** The session that asked to run the tool call, to answer it. */
  const askerOf = (toolCallId: string) =>
    events.find(
      e =>
        e.type === 'permission_asked' &&
        (e.data as {toolCallId?: unknown} | null)?.toolCallId === toolCallId,
    )?.sessionId;

  /** The agent a row says stopped, if that was its last stop and it can go on. */
  const continues = ({id, of}: Row) => {
    if (locked !== null || !stopsAgent(of)) return undefined;
    const {agent: name} = of.event;
    const last = everything.find(
      row => stopsAgent(row.of) && row.of.event.agent === name,
    );
    const agentId = agents.find(a => a.name === name)?.id;
    const agent = task.agents.find(a => a.id === agentId && a.canContinue);
    return last?.id === id && agent && !agent.running ? agent : undefined;
  };

  return (
    <section
      ref={section}
      aria-label="Activity"
      className="flex scroll-mt-14 flex-col gap-10"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-body font-semibold text-fg-soft">Activity</h2>
        <Segmented
          label="What shows of the activity"
          hideLabel
          options={VIEWS}
          value={view}
          onValueChange={setView}
        />
      </div>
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
      {(error ?? agentSwitch.error) && (
        <p role="alert" className="text-small text-failed">
          {error ?? agentSwitch.error}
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
            draft.add(files);
          }}
          onSend={async said => {
            setError(null);
            try {
              // One just dropped in may still be on its way.
              const {images, files} = await draft.ready();
              await comment.mutateAsync({
                taskId: task.id,
                text: said,
                ...(images.length > 0 && {images}),
                ...(files.length > 0 && {files: files.map(({path}) => path)}),
              });
              draft.clear();
              // What it was open to answer goes back to its row.
              onUp(null);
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
        className="flex flex-col gap-12 pt-10"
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
        {rows.length === 0 ? (
          !asked && (
            <p className="text-small text-faint">
              {everything.length === 0
                ? 'Nothing yet: what its agents do shows here once one starts on it.'
                : view === 'comments'
                  ? 'No comments yet.'
                  : 'No work yet.'}
            </p>
          )
        ) : (
          <HeldOpen value={search.held}>
            <Thread>
              {rows.map(row => {
                const agent = continues(row);
                return (
                  <ActivityRow
                    key={row.id}
                    row={row}
                    agentIdOf={agentIdOf}
                    onOpen={question => onUp({id: question.id, goTo: false})}
                    onContinue={agent && (() => agentSwitch.press(agent))}
                    answering={
                      row.of.kind === 'open' &&
                      row.of.question.id === answering?.id && (
                        <AgentQuestion
                          task={task}
                          agents={agents}
                          shown={answering}
                          up={up}
                          onUp={onUp}
                        />
                      )
                    }
                    onAnswer={(toolCallId, decision) => {
                      const sessionId = askerOf(toolCallId);
                      if (!sessionId) return;
                      return answerPermission
                        .mutateAsync({sessionId, toolCallId, decision})
                        .catch(fail);
                    }}
                  />
                );
              })}
            </Thread>
          </HeldOpen>
        )}
      </div>
    </section>
  );
}
