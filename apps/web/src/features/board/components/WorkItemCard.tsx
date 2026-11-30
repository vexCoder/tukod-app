import {Link} from '@tanstack/react-router';
import {KanbanCard} from '@tukod/ui';
import type {BoardWorkItem} from '@/lib/api';
import {useTestCasesIfLoaded} from '../api/board';
import {cardStateOf} from '../utils/board';
import type {OneLine} from '../utils/one-line';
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
}

/** A work item on its board, opening its page from its title. */
export function WorkItemCard({
  projectId,
  taskId,
  item,
  line,
  diff,
  tags,
}: WorkItemCardProps) {
  const {data: tests} = useTestCasesIfLoaded(taskId, item.number);
  return (
    <KanbanCard
      number={item.number}
      title={item.title}
      description={item.description.split('\n')[0] || undefined}
      tests={
        tests && tests.length > 0
          ? {
              passed: tests.filter(t => t.status === 'passed').length,
              total: tests.length,
            }
          : undefined
      }
      diff={diff.added + diff.removed > 0 ? diff : undefined}
      // On the board only what matters now: what failed, needs you, or runs.
      event={line && line.tone !== 'quiet' ? <LineOf line={line} /> : undefined}
      tags={tags}
      state={cardStateOf(item, line)}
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
