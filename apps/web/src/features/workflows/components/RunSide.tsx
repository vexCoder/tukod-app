import {LoopRounds, LoopStop, ProblemsPanel, RunPanel} from '@tukod/ui';
import type {
  BoardWorkItem,
  NodeTypeInfo,
  Workflow,
  WorkflowProblem,
  WorkItemEvent,
} from '@/lib/api';
import type {Follow} from '../utils/graph';
import {fineOf, fixPlaceOf, wordsOf} from '../utils/problems';
import {LOOP_LIMIT, nextOf, roundsOf, runsOf, stepsOf} from '../utils/run';
import {agentName} from '../utils/summary';

export interface RunSideProps {
  whole: Workflow;
  types: readonly NodeTypeInfo[];
  item: BoardWorkItem;
  events: readonly WorkItemEvent[];
  follow: Follow;
  /** The board's other work items' numbers, each with a run of its own. */
  others: readonly number[];
  onKeepGoing: () => unknown;
  onStopHere: () => unknown;
}

/**
 * A followed work item's run beside the canvas (handover §6, Following an
 * item): its steps and what comes next, or, when its loop was stopped, the
 * question whether to go on.
 */
export function RunSide({
  whole,
  types,
  item,
  events,
  follow,
  others,
  onKeepGoing,
  onStopHere,
}: RunSideProps) {
  const column = whole.columns.find(c => c.id === item.columnId);
  const number = `W${item.number}`;
  const other = others.find(n => n !== item.number);
  const note = `One run of ${whole.workflow.name}, for this item.${
    other === undefined
      ? ''
      : ` Each work item runs on its own: W${other}'s run is separate.`
  }`;
  const held = item.held;
  const sender = held ? agentName(whole, held.agentId) : null;
  const done =
    whole.columns.find(c => c.category === 'done')?.name ?? 'a done column';
  const at = column?.name ?? 'its column';
  const next = nextOf(follow, whole, types);
  return (
    <RunPanel
      number={number}
      title={item.title}
      {...(column && {column: {name: column.name, color: column.color}})}
      note={note}
      steps={stepsOf(runsOf(events), follow, whole, types)}
      {...(next && {next})}
    >
      {held && (
        <div className="flex flex-col gap-12">
          <LoopStop
            rounds={follow.rounds}
            onKeepGoing={onKeepGoing}
            onStopHere={onStopHere}
            note={`Keep going allows ${LOOP_LIMIT} more rounds. Stop here leaves ${number} in ${at} for you; drag it to ${done} when it's good.`}
          >
            {`${sender ?? 'Its agent'} has been sent ${number} ${follow.rounds} times without you stepping in. It's held in ${at}. Keep going?`}
          </LoopStop>
          <LoopRounds rounds={roundsOf(events, held.nodeId, follow.rounds)} />
        </div>
      )}
    </RunPanel>
  );
}

export interface ProblemsSideProps {
  whole: Workflow;
  problems: readonly WorkflowProblem[];
  /** Opens the Columns tab. */
  onOpenColumns: () => void;
  /** Picks the node at fault and glides to it. */
  onShowNode: (nodeId: string) => void;
}

/** What is wrong with the workflow beside the canvas, each problem with where it is fixed. */
export function ProblemsSide({
  whole,
  problems,
  onOpenColumns,
  onShowNode,
}: ProblemsSideProps) {
  return (
    <ProblemsPanel
      problems={problems.map(problem => {
        const place = fixPlaceOf(problem);
        const fix =
          place === 'columns'
            ? {label: 'Open Columns', onFix: onOpenColumns}
            : place === 'canvas' && problem.nodeId !== undefined
              ? {
                  label: 'Show it on the canvas',
                  onFix: () => onShowNode(problem.nodeId!),
                }
              : undefined;
        const words = wordsOf(
          problem,
          whole.nodes.find(n => n.id === problem.nodeId),
        );
        return {
          title: words.title,
          why: words.why,
          level: problem.level,
          ...(fix && {fix}),
        };
      })}
      fine={fineOf(whole)}
    />
  );
}
