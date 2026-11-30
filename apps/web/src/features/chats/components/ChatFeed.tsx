import {
  Activity,
  ChatEvent,
  CodeBlock,
  Command,
  Message,
  Mono,
  Output,
  PermissionPrompt,
  PlanSteps,
  Thinking,
  Took,
  Verb,
  WhereTag,
} from '@tukod/ui';
import {
  Brain,
  Check,
  CircleCheck,
  CircleStop,
  CircleX,
  FileText,
  Globe,
  ListTodo,
  LoaderCircle,
  type LucideIcon,
  MessageCircleQuestion,
  Pencil,
  Search,
  ShieldCheck,
  ShieldX,
  SquareTerminal,
  Trash2,
  Wrench,
  ArrowRight,
  X,
} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';
import type {ActivityItem, FeedItem, ToolKind} from '../utils/feed';
import {placeOf} from '../utils/where';

const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  read: FileText,
  edit: Pencil,
  delete: Trash2,
  move: ArrowRight,
  search: Search,
  execute: SquareTerminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Wrench,
  other: Wrench,
};

/** `14:07`, as the chat shows when something was said. */
export function clockOf(at: Date): string {
  return at.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
}

/** `6s` or `1m 4s`, as the chat shows how long something took. */
export function tookOf(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** An agent's words, with its fenced code shown as code. */
function Said({text}: {text: string}) {
  const parts = text.split(/```([\w-]*)\n([\s\S]*?)```/g);
  const out: ReactNode[] = [];
  for (let at = 0; at < parts.length; at += 3) {
    const words = parts[at]?.trim();
    if (words) {
      out.push(
        <p key={`t${at}`} className="whitespace-pre-wrap">
          {words}
        </p>,
      );
    }
    const code = parts[at + 2];
    if (code !== undefined) {
      out.push(
        <CodeBlock
          key={`c${at}`}
          code={code.replace(/\n$/, '')}
          language={parts[at + 1] || undefined}
        />,
      );
    }
  }
  return <div className="flex flex-col gap-8">{out}</div>;
}

function Line({item, onAnswer}: {item: ActivityItem; onAnswer?: Answer}) {
  const time = clockOf(item.at);
  switch (item.kind) {
    case 'thought':
      return (
        <ChatEvent
          icon={Brain}
          detail={<p className="text-small text-faint italic">{item.text}</p>}
        >
          <span className="text-faint italic">
            {item.ms === null ? 'Thought' : `Thought for ${tookOf(item.ms)}`}
          </span>
        </ChatEvent>
      );
    case 'tool': {
      const mark =
        item.status === 'running' ? (
          <LoaderCircle
            aria-label="running"
            size={12}
            className="shrink-0 animate-spin text-working"
          />
        ) : item.status === 'failed' ? (
          <X aria-label="failed" size={12} className="shrink-0 text-failed" />
        ) : (
          <Check aria-label="done" size={12} className="shrink-0 text-done" />
        );
      const what = (
        <>
          {item.verb && <Verb>{item.verb}</Verb>}
          {item.tool === 'execute' ? (
            <Command>{item.target}</Command>
          ) : (
            <Mono>{item.target}</Mono>
          )}
          {mark}
        </>
      );
      return (
        <ChatEvent
          icon={TOOL_ICONS[item.tool]}
          tone={item.status === 'failed' ? 'text-failed' : undefined}
          detail={
            item.output ? (
              <Output lines={item.output.split('\n').map(text => ({text}))} />
            ) : undefined
          }
        >
          {what}
        </ChatEvent>
      );
    }
    case 'permission':
      if (item.answer === null) {
        return (
          <PermissionPrompt
            command={item.title}
            onAllow={() => onAnswer?.(item.toolCallId, 'allow')}
            onReject={() => onAnswer?.(item.toolCallId, 'reject')}
          />
        );
      }
      return (
        <ChatEvent
          icon={item.answer === 'allow' ? ShieldCheck : ShieldX}
          tone={item.answer === 'allow' ? 'text-done' : 'text-faint'}
          time={time}
        >
          <Verb>
            {item.answer === 'allow'
              ? 'Allowed'
              : item.answer === 'reject'
                ? 'Rejected'
                : 'Not answered'}
          </Verb>
          <Command>{item.title}</Command>
        </ChatEvent>
      );
    case 'plan':
      return (
        <ChatEvent
          icon={ListTodo}
          detail={<PlanSteps steps={item.steps} />}
          defaultOpen
        >
          <Verb>Plan</Verb>
          <Took>{`${item.steps.filter(s => s.state === 'done').length}/${item.steps.length}`}</Took>
        </ChatEvent>
      );
    case 'end':
      return (
        <ChatEvent
          icon={item.stopped ? CircleStop : CircleCheck}
          tone={item.stopped ? 'text-faint' : 'text-done'}
        >
          <span className="text-fg-soft">
            {item.stopped ? 'Stopped' : 'Done'}
          </span>
          <span className="text-faint">
            {[
              item.ms === null ? null : tookOf(item.ms),
              item.tools > 0
                ? `${item.tools} tool call${item.tools === 1 ? '' : 's'}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </ChatEvent>
      );
    case 'failed':
      return (
        <ChatEvent icon={CircleX} tone="text-failed" time={time}>
          <span className="text-failed/80">{item.message}</span>
        </ChatEvent>
      );
    case 'note':
      return (
        <ChatEvent
          icon={
            item.tone === 'failed'
              ? CircleX
              : item.tone === 'needs-you'
                ? MessageCircleQuestion
                : ArrowRight
          }
          tone={
            item.tone === 'failed'
              ? 'text-failed'
              : item.tone === 'needs-you'
                ? 'text-needs-you'
                : undefined
          }
          time={time}
        >
          <span
            className={
              item.tone === 'failed'
                ? 'text-failed/80'
                : item.tone === 'needs-you'
                  ? 'text-needs-you/80'
                  : 'text-muted'
            }
          >
            {item.text}
          </span>
        </ChatEvent>
      );
  }
}

type Answer = (toolCallId: string, decision: 'allow' | 'reject') => unknown;

export interface ChatFeedProps {
  items: readonly FeedItem[];
  /** Who the agent is, like `Claude Code`. */
  agent?: string;
  /** Answers a permission question the agent waits on. */
  onAnswer?: Answer;
}

/** A chat's messages and the activity between them, oldest first. */
export function ChatFeed({
  items,
  agent = 'Claude Code',
  onAnswer,
}: ChatFeedProps) {
  return (
    <>
      {items.map(item => {
        switch (item.kind) {
          case 'you':
            return (
              <Message
                key={item.id}
                kind="you"
                author="You"
                time={clockOf(item.at)}
                where={
                  item.where === null ? undefined : (
                    <WhereTag {...placeOf(item.where)} />
                  )
                }
              >
                <p className="whitespace-pre-wrap">{item.text}</p>
              </Message>
            );
          case 'agent':
            return (
              <Message
                key={item.id}
                kind="agent"
                author={agent}
                time={item.at ? clockOf(item.at) : undefined}
                thinking={item.streaming}
              >
                <Said text={item.text} />
              </Message>
            );
          case 'thinking':
            return (
              <Activity key={item.id}>
                <Thinking
                  took={
                    item.since
                      ? tookOf(Date.now() - item.since.getTime())
                      : undefined
                  }
                  thought={item.text}
                />
              </Activity>
            );
          case 'activity':
            return (
              <Activity key={item.id}>
                {item.items.map(line => (
                  <Fragment key={line.id}>
                    <Line item={line} onAnswer={onAnswer} />
                  </Fragment>
                ))}
              </Activity>
            );
        }
      })}
    </>
  );
}
