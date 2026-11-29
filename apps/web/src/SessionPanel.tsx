// A temporary session panel: enough to talk to the project's agent in its
// chats and see what it does. The real UI replaces it.
import {useRouterState} from '@tanstack/react-router';
import {useEffect, useState, type FormEvent} from 'react';
import {
  messageOf,
  type Api,
  type Chat,
  type SessionEvent,
  type SessionStatus,
  type SessionUpdate,
} from './api';
import {viewOf} from './view';

/** A field of an event's data, as text. */
function field(event: SessionEvent, name: string): string {
  const value = (event.data as Record<string, unknown>)[name];
  return typeof value === 'string' ? value : '';
}

/** The lines for an event: none for events not worth a line. */
function linesOf(event: SessionEvent): Array<{who: string; text: string}> {
  const line = lineOf(event);
  // What the agent was told with a prompt, like where the person was.
  const context = event.type === 'prompt' ? field(event, 'context') : '';
  return [
    ...(context ? [{who: 'Told', text: context}] : []),
    ...(line ? [line] : []),
  ];
}

/** One line for an event, or `null` for events not worth a line. */
function lineOf(event: SessionEvent): {who: string; text: string} | null {
  switch (event.type) {
    case 'prompt':
      return {who: 'You', text: field(event, 'text')};
    case 'message':
      return {who: 'Agent', text: field(event, 'text')};
    case 'thought':
      return {who: 'Thinking', text: field(event, 'text')};
    case 'tool_call':
      return {who: 'Tool', text: field(event, 'title') || 'tool'};
    case 'permission':
      return {who: 'Asked', text: field(event, 'decision')};
    case 'failed':
      return {who: 'Failed', text: field(event, 'message')};
    case 'resume_failed':
      return {who: 'Note', text: `Started over: ${field(event, 'message')}`};
    default:
      return null;
  }
}

/** After these, no text is streaming in. */
const DRAFT_ENDS = new Set(['message', 'thought', 'stop', 'failed']);

/** The permission questions nobody has answered yet. */
function openQuestions(events: SessionEvent[]): SessionEvent[] {
  const answered = new Set(
    events
      .filter(e => e.type === 'permission')
      .map(e => field(e, 'toolCallId')),
  );
  return events.filter(
    e => e.type === 'permission_asked' && !answered.has(field(e, 'toolCallId')),
  );
}

export function SessionPanel({api, projectId}: {api: Api; projectId: string}) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [draft, setDraft] = useState<{who: string; text: string} | null>(null);
  const [status, setStatus] = useState<SessionStatus>('idle');
  const [queued, setQueued] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The route the person is on, to tell the agent where they are.
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});

  // The latest chat, made if the project has none yet, among all of them.
  useEffect(() => {
    api.sessions.getProjectSession
      .query({projectId})
      .then(async latest => {
        setChats(await api.sessions.listProjectSessions.query({projectId}));
        setSessionId(latest.id);
      })
      .catch((e: unknown) => setError(messageOf(e)));
  }, [api, projectId]);

  // One stream gives the status, the saved log, then everything new.
  useEffect(() => {
    if (sessionId === null) return;
    const hear = (update: SessionUpdate) => {
      if (update.type === 'status') {
        setStatus(update.status);
        setQueued(update.queued);
      } else if (update.type === 'text') {
        const who = update.chunk.kind === 'message' ? 'Agent' : 'Thinking';
        setDraft(d =>
          d?.who === who
            ? {who, text: d.text + update.chunk.text}
            : {who, text: update.chunk.text},
        );
      } else {
        const {event} = update;
        if (DRAFT_ENDS.has(event.type)) setDraft(null);
        setEvents(all =>
          all.some(e => e.id === event.id) ? all : [...all, event],
        );
      }
    };
    const subscription = api.sessions.watchEvents.subscribe(
      {sessionId},
      {onData: hear, onError: e => setError(messageOf(e))},
    );
    return () => subscription.unsubscribe();
  }, [api, sessionId]);

  /** Runs a call, and shows why if it fails. */
  function run(work: () => Promise<unknown>): void {
    setError(null);
    work().catch((e: unknown) => setError(messageOf(e)));
  }

  /** Shows another chat: its stream starts afresh. */
  function open(id: string): void {
    setEvents([]);
    setDraft(null);
    setStatus('idle');
    setQueued([]);
    setSessionId(id);
  }

  function newChat(): void {
    run(async () => {
      const chat = await api.sessions.createProjectSession.mutate({projectId});
      setChats(all => [...all, chat]);
      open(chat.id);
    });
  }

  function send(whenBusy: 'queue' | 'interrupt'): void {
    if (text.trim() === '' || sessionId === null) return;
    setText('');
    const view = viewOf(routeId);
    run(() =>
      api.sessions.sendMessage.mutate({sessionId, text, whenBusy, view}),
    );
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    send('queue');
  }

  const lines = events.flatMap(event => {
    return linesOf(event).map((line, at) => ({
      id: `${event.id}-${at}`,
      ...line,
    }));
  });

  return (
    <section aria-label="Session">
      <h2>Session</h2>
      <div className="row-form" role="group" aria-label="Chats">
        <label>
          Chat
          <select value={sessionId ?? ''} onChange={e => open(e.target.value)}>
            {chats.map((chat, at) => (
              <option key={chat.id} value={chat.id}>
                Chat {at + 1}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="button" onClick={newChat}>
            New chat
          </button>
        </div>
      </div>
      <p className="path">
        {status === 'idle'
          ? 'Idle'
          : status === 'waiting'
            ? 'Waiting for your answer'
            : 'Working…'}
        {queued.length > 0 && ` · ${queued.length} queued`}
      </p>
      {error && <p role="alert">{error}</p>}
      <ol className="session-log">
        {lines.map(line => (
          <li key={line.id} className={`who-${line.who.toLowerCase()}`}>
            <strong>{line.who}</strong>
            <span>{line.text}</span>
          </li>
        ))}
        {draft && (
          <li className={`who-${draft.who.toLowerCase()}`}>
            <strong>{draft.who}</strong>
            <span>{draft.text}</span>
          </li>
        )}
      </ol>
      {sessionId !== null &&
        openQuestions(events).map(question => {
          const toolCallId = field(question, 'toolCallId');
          const answer = (decision: 'allow' | 'reject') =>
            run(() =>
              api.sessions.answerPermission.mutate({
                sessionId,
                toolCallId,
                decision,
              }),
            );
          const call = (question.data as {toolCall?: {title?: string}})
            .toolCall;
          return (
            <div key={question.id} className="row-form" role="group">
              <span>The agent asks: {call?.title ?? toolCallId}</span>
              <div className="actions">
                <button type="button" onClick={() => answer('allow')}>
                  Allow
                </button>
                <button type="button" onClick={() => answer('reject')}>
                  Reject
                </button>
              </div>
            </div>
          );
        })}
      <form className="row-form" aria-label="Message" onSubmit={submit}>
        <label>
          Message
          <textarea value={text} onChange={e => setText(e.target.value)} />
        </label>
        <div className="actions">
          <button type="submit">Send</button>
          <button
            type="button"
            disabled={status === 'idle'}
            onClick={() => send('interrupt')}
          >
            Send now
          </button>
          <button
            type="button"
            disabled={status === 'idle'}
            onClick={() =>
              sessionId !== null &&
              run(() => api.sessions.stopSession.mutate({sessionId}))
            }
          >
            Stop
          </button>
          <button
            type="button"
            onClick={() => run(() => api.sessions.stopAllSessions.mutate())}
          >
            Stop all
          </button>
        </div>
      </form>
    </section>
  );
}
