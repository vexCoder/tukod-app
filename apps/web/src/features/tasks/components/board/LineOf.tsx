import {EventLine} from '@tukod/ui';
import {
  ArrowRightLeft,
  Ban,
  Brain,
  CircleHelp,
  CircleX,
  FilePen,
  FileText,
  Globe,
  type LucideIcon,
  MessageSquare,
  Search,
  Terminal,
  Trash2,
  TriangleAlert,
  Wrench,
  ArrowRight,
} from 'lucide-react';
import type {ToolKind} from '@/utils/session-feed/feed';
import type {OneLine} from '../../utils/board/one-line';

const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  read: FileText,
  edit: FilePen,
  delete: Trash2,
  move: ArrowRight,
  search: Search,
  execute: Terminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Wrench,
  other: Wrench,
};

const ICONS: Record<Exclude<OneLine['about'], 'tool'>, LucideIcon> = {
  refused: Ban,
  loop: TriangleAlert,
  move: CircleX,
  turn: CircleX,
  permission: TriangleAlert,
  question: CircleHelp,
  thought: Brain,
  message: MessageSquare,
  note: ArrowRightLeft,
};

/** A work item's one line, as an event line: its icon, tone and words. */
export function LineOf({line}: {line: OneLine}) {
  const icon =
    line.about === 'tool'
      ? TOOL_ICONS[line.tool ?? 'other']
      : ICONS[line.about];
  return (
    <EventLine
      tone={line.tone}
      icon={icon}
      of={line.of}
      code={line.code}
      id={line.id}
    >
      {line.text}
    </EventLine>
  );
}
