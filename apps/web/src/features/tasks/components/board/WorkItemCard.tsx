import {Link} from '@tanstack/react-router';
import {KanbanCard, TextAction} from '@tukod/ui';
import {CircleStop, Play} from 'lucide-react';
import {useState} from 'react';
import {type BoardWorkItem, messageOf} from '@/lib/api';
import {useHeldLoop} from '../../api/board';
import {useReadOnly} from '../../hooks/read-only';
import {cardStateOf} from '../../utils/board/board';
import {
  itemLineOf,
  type OneLine,
  type Refused,
} from '../../utils/board/one-line';
import {LineOf} from './LineOf';

export interface WorkItemCardProps {
  projectId: string;
  taskId: string;
  item: BoardWorkItem;
  /** Its story's one line: what failed, what needs you, or what its agent is doing. */
  line: OneLine | null;
  /** A move of it the workflow just refused: a red edge, and its words lead the line. */
  refused?: Refused | null;
  /** The lines its agents added and removed so far. */
  diff: {added: number; removed: number};
  /** Its tags' names, in its order. */
  tags: readonly string[];
  /** How full its agents' context is; the card warns only from 85%. */
  context?: {used: number; size: number} | null;
}

/**
 * A work item on its board, opening its page from its title. A loop the
 * workflow stopped shows on it, with Keep going and Stop here.
 */
export function WorkItemCard({
  projectId,
  taskId,
  item,
  line,
  refused = null,
  diff,
  tags,
  context = null,
}: WorkItemCardProps) {
  // A task that can only be read has its agents stopped: no card glows or
  // asks, and only what failed still shows.
  const readOnly = useReadOnly();
  const {keepGoing, stopHere} = useHeldLoop({id: taskId, projectId});
  const [error, setError] = useState<string | null>(null);
  const said = itemLineOf(item, line, refused);
  const shown = readOnly && said?.tone !== 'failed' ? null : said;
  const state = cardStateOf(item, said);
  const which = {taskId, number: item.number};
  const fail = (e: unknown) => setError(messageOf(e));
  return (
    <KanbanCard
      // A new refusal shakes it again.
      key={refused?.id ?? 'card'}
      number={item.number}
      title={item.title}
      description={item.description.split('\n')[0] || undefined}
      tests={item.tests.total > 0 ? item.tests : undefined}
      diff={diff.added + diff.removed > 0 ? diff : undefined}
      context={context}
      // On the board only what matters now: what failed, needs you, or runs.
      event={
        <>
          {shown && shown.tone !== 'quiet' && <LineOf line={shown} />}
          {error && (
            <p role="alert" className="text-small text-failed">
              {error}
            </p>
          )}
        </>
      }
      actions={
        item.held && !readOnly ? (
          <>
            <TextAction
              kind="go"
              icon={Play}
              onClick={() => {
                setError(null);
                return keepGoing.mutateAsync(which).catch(fail);
              }}
            >
              Keep going
            </TextAction>
            <TextAction
              kind="link"
              icon={CircleStop}
              onClick={() => {
                setError(null);
                return stopHere.mutateAsync(which).catch(fail);
              }}
            >
              Stop here
            </TextAction>
          </>
        ) : undefined
      }
      tags={tags}
      state={readOnly && state === 'working' ? 'idle' : state}
      refused={refused !== null}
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
