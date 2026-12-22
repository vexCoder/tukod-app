import {ProblemsPanel} from '@tukod/ui';
import type {Workflow, WorkflowProblem} from '@/lib/api';
import {fineOf, wordsOf} from '../utils/problems';

export interface ProblemsSideProps {
  whole: Workflow;
  problems: readonly WorkflowProblem[];
  /** Picks the node at fault and glides to it. */
  onShowNode: (nodeId: string) => void;
}

/** What is wrong with the workflow beside the canvas, each problem with where it is fixed. */
export function ProblemsSide({whole, problems, onShowNode}: ProblemsSideProps) {
  return (
    <ProblemsPanel
      problems={problems.map(problem => {
        const {nodeId} = problem;
        const fix =
          nodeId === undefined
            ? undefined
            : {
                label: 'Show it on the canvas',
                onFix: () => onShowNode(nodeId),
              };
        const words = wordsOf(
          problem,
          whole.nodes.find(n => n.id === nodeId),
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
