import {ProblemsPanel} from '@tukod/ui';
import type {Workflow, WorkflowProblem} from '@/lib/api';
import {fineOf, fixPlaceOf, wordsOf} from '../utils/problems';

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
