import {Link} from '@tanstack/react-router';
import {KanbanCard} from '@tukod/ui';
import type {BoardWorkItem} from '@/lib/api';
import {useReadOnly} from '../../hooks/read-only';
import {cardStateOf} from '../../utils/board/board';
import type {OneLine} from '../../utils/board/one-line';
import {LineOf} from './LineOf';

export interface WorkItemCardProps {
  projectId: string;
  taskId: string;
  item: BoardWorkItem;
  /** Its one line: what failed, what needs you, or what its agent is doing. */
  line: OneLine | null;
  /** The lines its agents added and removed so far. */
  diff: {added: number; removed: number};
  /** Its tags' names, in its order. */
  tags: readonly string[];
  /** How full its agents' context is; the card warns only from 85%. */
  context?: {used: number; size: number} | null;
}

/** A work item on its board, opening its page from its title. */
export function WorkItemCard({
  projectId,
  taskId,
  item,
  line,
  diff,
  tags,
  context = null,
}: WorkItemCardProps) {
  // A cancelled task's agents are stopped: no card glows or asks, and only
  // what failed still shows.
  const readOnly = useReadOnly();
  const shown = readOnly && line?.tone !== 'failed' ? null : line;
  const state = cardStateOf(item, line);
  return (
    <KanbanCard
      number={item.number}
      title={item.title}
      description={item.description.split('\n')[0] || undefined}
      tests={item.tests.total > 0 ? item.tests : undefined}
      diff={diff.added + diff.removed > 0 ? diff : undefined}
      context={context}
      // On the board only what matters now: what failed, needs you, or runs.
      event={
        shown && shown.tone !== 'quiet' ? <LineOf line={shown} /> : undefined
      }
      tags={tags}
      state={readOnly && state === 'working' ? 'idle' : state}
      render={
        <Link
          to="/projects/$projectId/tasks/$taskId/items/$number"
          params={{projectId, taskId, number: item.number}}
          // The card is dragged, not the link: a link's own drag would end it.
          draggable={false}
        />
      }
    />
  );
}
