import {EventLine} from '@tukod/ui';
import {
  Ban,
  CircleHelp,
  CircleStop,
  Hammer,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import type {CardLine, LineAbout} from '../../utils/board/board';

const ICONS: Record<LineAbout, LucideIcon> = {
  question: CircleHelp,
  permission: TriangleAlert,
  refused: Ban,
  stopped: CircleStop,
  would_lose: TriangleAlert,
  working: Hammer,
};

/** A task's one line, on its card and in the list: what waits on you, went wrong or is being done. */
export function TaskLine({line}: {line: CardLine}) {
  return (
    <EventLine
      tone={line.tone}
      icon={ICONS[line.about]}
      of={line.of}
      id={line.id}
    >
      {line.text}
    </EventLine>
  );
}
