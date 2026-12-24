import {Button} from '@ui-sdk/react/button';
import {X} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from 'react';
import type {Mention} from '../../bits/MentionDeck';
import {cn} from '../../utils/cn';
import {splitTags} from '../../utils/task-tag';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from './ColumnMark';

/** A task as a tag of it shows. */
export interface TaggedTask {
  /** Its key, like TUK-9. */
  key: string;
  title: string;
  /** Its column's colour; gray in none. */
  color: ColumnColor;
}

export interface TaskChipProps {
  task: TaggedTask;
  /** Said with its title while hovered, like where it is. */
  note?: string;
  /** A router's link to its page. Without one it is only a mark. */
  render?: ComponentProps<typeof Button>['render'];
  /** Shows an × that takes it off. */
  onRemove?: () => void;
  className?: string;
}

/** A task named where others are talked about: its column's colour and its key. */
export function TaskChip({
  task,
  note,
  render,
  onRemove,
  className,
}: TaskChipProps) {
  const look = cn(
    'inline-flex h-20 items-center gap-6 bg-control px-6 align-middle whitespace-nowrap font-mono text-small text-fg-soft no-underline',
    render && 'transition-colors duration-120 hover:bg-chip hover:text-fg',
    className,
  );
  const title = note ? `${task.title} · ${note}` : task.title;
  const named = (
    <>
      <ColumnMark color={task.color} size={6} decorative />
      {task.key}
    </>
  );
  const link =
    'cursor-default outline-none focus-visible:outline-1 focus-visible:outline-accent-ink';
  if (render && !onRemove) {
    return (
      <Button render={render} title={title} className={cn(look, link)}>
        {named}
      </Button>
    );
  }
  return (
    <span title={title} className={look}>
      {render ? (
        <Button
          render={render}
          className={cn(
            'inline-flex items-center gap-6 text-inherit no-underline',
            link,
          )}
        >
          {named}
        </Button>
      ) : (
        named
      )}
      {onRemove && (
        <Button
          aria-label={`Remove ${task.key}`}
          onClick={onRemove}
          className="inline-flex text-faint outline-none hover:text-muted focus-visible:outline-1 focus-visible:outline-accent-ink"
        >
          <Icon icon={X} size={12} />
        </Button>
      )}
    </span>
  );
}

export interface TaskTagsValue {
  /** The project's tasks, in the order a `#` lists them. */
  tasks: readonly TaggedTask[];
  /** A router's link to a task's page. */
  linkTo: (task: TaggedTask) => ComponentProps<typeof Button>['render'];
}

const TaskTags = createContext<TaskTagsValue | null>(null);

/** Around what tags tasks: a `#` in its fields lists these, and their tags in its texts are links. */
export function TaskTagsProvider({
  children,
  tasks,
  linkTo,
}: TaskTagsValue & {children: ReactNode}) {
  const value = useMemo(() => ({tasks, linkTo}), [tasks, linkTo]);
  return <TaskTags.Provider value={value}>{children}</TaskTags.Provider>;
}

const NONE: readonly Mention[] = [];

/** The tasks a `#` can tag here: none outside a TaskTagsProvider. */
export function useTaskMentions(): readonly Mention[] {
  const tags = useContext(TaskTags);
  return useMemo(
    () =>
      tags?.tasks.map(({key, title, color}) => ({
        id: key,
        key,
        name: title,
        icon: <ColumnMark color={color} decorative />,
      })) ?? NONE,
    [tags],
  );
}

/** A tag in a text: the task's chip, or the words as written if there is no such task. */
export function TaskTag({tag, children}: {tag: string; children: ReactNode}) {
  const tags = useContext(TaskTags);
  const task = tags?.tasks.find(({key}) => key === tag);
  if (!tags || !task) return children;
  return <TaskChip task={task} render={tags.linkTo(task)} />;
}

/** Plain words, with the tasks tagged in them as chips. */
export function TaggedText({text}: {text: string}) {
  return splitTags(text).map((part, at) =>
    'tag' in part ? (
      <TaskTag key={at} tag={part.tag}>
        {part.text}
      </TaskTag>
    ) : (
      part.text
    ),
  );
}
