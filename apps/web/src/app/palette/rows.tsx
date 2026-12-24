// What was found, as the command palette's rows show it.
import {
  AgentLogo,
  ColumnMark,
  Icon,
  type PaletteRow,
  type PlanItemStatus,
  WorkItemMark,
} from '@tukod/ui';
import {
  Bot,
  CircleCheck,
  CircleMinus,
  CircleQuestionMark,
  CircleX,
  File,
  Flag,
  Folder,
  KeyRound,
  List,
  type LucideIcon,
  MessageSquare,
  Square,
  SquareCheck,
  Tag,
  Target,
  Workflow,
} from 'lucide-react';
import type {ReactNode} from 'react';
import type {Found} from '@/lib/api';
import {whenOf} from './utils/when';

const NAMES: Record<Found['kind'], string> = {
  task: 'Task',
  question: 'Question',
  goal: 'Goal',
  milestone: 'Milestone',
  work_item: 'Work item',
  test_case: 'Test case',
  activity: 'Activity',
  project: 'Project',
  chat: 'Chat',
  fact: 'Fact',
  label: 'Label',
  env: 'Env',
  file: 'File',
  workflow: 'Workflow',
  agent: 'Agent',
};

const ICONS: Partial<Record<Found['kind'], LucideIcon>> = {
  goal: Target,
  milestone: Flag,
  activity: MessageSquare,
  project: Folder,
  chat: MessageSquare,
  fact: List,
  label: Tag,
  env: KeyRound,
  file: File,
  workflow: Workflow,
  agent: Bot,
};

/** How a question or a test case stands. */
const STATES: Partial<
  Record<NonNullable<Found['status']>, {icon: LucideIcon; tone: string}>
> = {
  open: {icon: CircleQuestionMark, tone: 'text-needs-you'},
  answered: {icon: CircleCheck, tone: 'text-done'},
  skipped: {icon: CircleMinus, tone: 'text-faint'},
  passed: {icon: SquareCheck, tone: 'text-done'},
  failed: {icon: CircleX, tone: 'text-failed'},
  untested: {icon: Square, tone: 'text-faint'},
};

function markOf({kind, task, status, agent}: Found): ReactNode {
  if (kind === 'task') {
    return (
      <span className="flex w-14 justify-center">
        <ColumnMark color={task?.column?.color ?? 'gray'} decorative />
      </span>
    );
  }
  if (kind === 'work_item') {
    return <WorkItemMark status={status as PlanItemStatus} size={14} />;
  }
  if (kind === 'activity' && agent !== null) return <AgentLogo agent={agent} />;
  const state = status && STATES[status];
  if (state) return <Icon icon={state.icon} className={state.tone} />;
  return <Icon icon={ICONS[kind] ?? Square} />;
}

const LETTERS: Partial<Record<Found['kind'], string>> = {
  question: 'Q',
  goal: 'G',
  milestone: 'M',
  work_item: 'W',
  test_case: 'T',
};

function numberOf({kind, task, number}: Found): string | undefined {
  if (kind === 'task') return task?.key;
  const letter = LETTERS[kind];
  return letter && number !== null ? `${letter}${number}` : undefined;
}

function whereOf(
  {kind, task, project, workflow, at}: Found,
  now: Date,
): string | undefined {
  switch (kind) {
    case 'task':
      return task?.column?.name;
    case 'project':
    case 'workflow':
      return undefined;
    case 'agent':
      return workflow?.name;
    default: {
      // A chat with no project is about the workflows.
      const place = task?.key ?? project?.name ?? 'Workflows';
      return at === null ? place : `${place} · ${whenOf(at, now)}`;
    }
  }
}

/** Something found, in the section `under`. */
export function rowOf(found: Found, under: string, now: Date): PaletteRow {
  const {kind, id, title, passage} = found;
  return {
    id: `${under} ${id}`,
    mark: markOf(found),
    number: numberOf(found),
    text: title,
    passage: passage ?? undefined,
    where: whereOf(found, now),
    kind: NAMES[kind],
  };
}

/** A chat the person had open, by its name. */
export function chatRow(
  id: string,
  name: string,
  project: string | undefined,
): PaletteRow {
  return {
    id: `recent ${id}`,
    mark: <Icon icon={MessageSquare} />,
    text: name,
    where: project ?? 'Workflows',
    kind: 'Chat',
  };
}
