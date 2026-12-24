import {Button} from '@ui-sdk/react/button';
import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@ui-sdk/react/tooltip';
import {X} from 'lucide-react';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react';
import type {Mention} from '../../bits/MentionDeck';
import {cn} from '../../utils/cn';
import {namedBy, splitTags} from '../../utils/task-tag';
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

const CHIP =
  'inline-flex h-20 items-center gap-6 bg-control px-6 align-middle whitespace-nowrap font-mono text-small text-fg-soft no-underline';
const CHIP_HOVER = 'transition-colors duration-120 hover:bg-chip hover:text-fg';
const LINK =
  'cursor-default outline-none focus-visible:outline-1 focus-visible:outline-accent-ink';

/** A task named where others are talked about: its column's colour and its key. */
export function TaskChip({
  task,
  note,
  render,
  onRemove,
  className,
}: TaskChipProps) {
  const look = cn(CHIP, render && CHIP_HOVER, className);
  const title = note ? `${task.title} · ${note}` : task.title;
  const named = (
    <>
      <ColumnMark color={task.color} size={6} decorative />
      {task.key}
    </>
  );
  if (render && !onRemove) {
    return (
      <Button render={render} title={title} className={cn(look, LINK)}>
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
            LINK,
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

/** A part of a task as a tag of it shows, like a place in its scope or a question. */
export interface TaggedPart {
  /** What names it in its task, like S1 or Q2. */
  key: string;
  /** What names it in a list. */
  name: string;
  /** Its name in full, on hover. */
  title: string;
  /** More of it, under its title on hover, like a question's answer. */
  about?: string;
  /** Faint, at the end of its row, like `Open`. */
  note?: string;
  /** What shows where it is at, as it does on its task's page. */
  mark: ReactNode;
}

/** What a part is, as its chip says it while hovered. */
type Said = Pick<TaggedPart, 'title' | 'about'>;
type Hover = ReturnType<typeof createTooltipController<Said>>;

/** A part named where it is talked about: its mark and its key, what it is on hover. */
function PartChip({
  part: {key, title, about, mark},
  hover,
  render,
}: {
  part: TaggedPart;
  hover: Hover;
  render: ComponentProps<typeof Button>['render'];
}) {
  return (
    <TooltipTrigger
      controller={hover}
      payload={{title, about}}
      render={<Button render={render} />}
      className={cn(CHIP, CHIP_HOVER, LINK)}
    >
      {mark}
      {key}
    </TooltipTrigger>
  );
}

export interface TaskTagsValue {
  /** The project's tasks, in the order a `#` lists them. */
  tasks: readonly TaggedTask[];
  /** The task whose page this is, whose parts a `#` lists before the tasks. */
  own?: {key: string; parts: readonly TaggedPart[]} | undefined;
  /** A router's link to a task's page by its key, or to a part of it, like S1. */
  linkTo: (
    key: string,
    part?: string,
  ) => ComponentProps<typeof Button>['render'];
}

const TaskTags = createContext<(TaskTagsValue & {hover: Hover}) | null>(null);

/** Around what tags tasks: a `#` in its fields lists these, and their tags in its texts are links. */
export function TaskTagsProvider({
  children,
  tasks,
  own,
  linkTo,
}: TaskTagsValue & {children: ReactNode}) {
  const [hover] = useState(() => createTooltipController<Said>());
  const value = useMemo(
    () => ({tasks, own, linkTo, hover}),
    [tasks, own, linkTo, hover],
  );
  return (
    <TaskTags.Provider value={value}>
      {children}
      {/* One for them all, out of the texts: a search in one reads only its words. */}
      <Tooltip controller={hover} delay={0} type="description">
        <TooltipContent<Said> className="z-50 flex max-w-320 flex-col border border-edge bg-raised px-10 py-6 text-small leading-20 shadow-menu">
          {({payload}) =>
            payload && (
              <>
                <span className="wrap-anywhere text-fg">{payload.title}</span>
                {payload.about && (
                  <span className="line-clamp-3 text-muted">
                    {payload.about}
                  </span>
                )}
              </>
            )
          }
        </TooltipContent>
      </Tooltip>
    </TaskTags.Provider>
  );
}

const NONE: readonly Mention[] = [];

/** A row's mark, in a column as wide as the widest. */
const marked = (mark: ReactNode) => (
  <span className="flex w-14 shrink-0 justify-center">{mark}</span>
);

/** What a `#` can tag here, the parts of the page's own task first: nothing outside a TaskTagsProvider. */
export function useTagMentions(): readonly Mention[] {
  const tags = useContext(TaskTags);
  return useMemo(
    () =>
      tags
        ? [
            ...(tags.own?.parts ?? []).map(({key, name, note, mark}) => ({
              id: key,
              key,
              name,
              icon: marked(mark),
              ...(note !== undefined && {note}),
            })),
            ...tags.tasks.map(({key, title, color}) => ({
              id: key,
              key,
              name: title,
              icon: marked(<ColumnMark color={color} decorative />),
            })),
          ]
        : NONE,
    [tags],
  );
}

/** A tag in a text: the chip of the task or part, or the words as written if there is none. */
export function TaskTag({tag, children}: {tag: string; children: ReactNode}) {
  const tags = useContext(TaskTags);
  if (!tags) return children;
  const {task: key, part: named} = namedBy(tag);
  if (named !== undefined && (key === undefined || key === tags.own?.key)) {
    const part = tags.own?.parts.find(p => p.key === named);
    if (!tags.own || !part) return children;
    return (
      <PartChip
        part={part}
        hover={tags.hover}
        render={tags.linkTo(tags.own.key, named)}
      />
    );
  }
  const task = tags.tasks.find(t => t.key === key);
  if (!task) return children;
  // What another task's part says isn't read here: it shows as its task's.
  return (
    <TaskChip
      task={{...task, key: tag}}
      render={tags.linkTo(task.key, named)}
    />
  );
}

/** Plain words, with the tasks and parts tagged in them as chips. */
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
