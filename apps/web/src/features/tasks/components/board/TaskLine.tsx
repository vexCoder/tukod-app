import {EventLine} from '@tukod/ui';
import {
  Ban,
  CircleHelp,
  CircleStop,
  CircleX,
  Hammer,
  LoaderCircle,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import type {CardLine, LineAbout} from '../../utils/board/board';

const ICONS: Record<LineAbout, LucideIcon> = {
  question: CircleHelp,
  permission: TriangleAlert,
  refused: Ban,
  stopped: CircleStop,
  going: LoaderCircle,
  not_gone: CircleX,
  working: Hammer,
};

/** A task's one line, on its card and in the list: what waits on you, went wrong or is being done. */
export function TaskLine({line}: {line: CardLine}) {
  return (
    <EventLine
      tone={line.tone}
      icon={ICONS[line.about]}
      spins={line.about === 'going'}
      of={line.of}
      id={line.id}
    >
      {line.text}
    </EventLine>
  );
}
