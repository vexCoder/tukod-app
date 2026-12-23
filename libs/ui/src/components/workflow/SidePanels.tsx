import {CircleCheck, CircleX, TriangleAlert} from 'lucide-react';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';

/** One thing wrong with a workflow, and how to fix it. */
export interface ProblemCard {
  /** What is wrong, like `No done column`. */
  title: string;
  /** Why it matters, or how to fix it. */
  why: string;
  /** An error stops the workflow; a warning only might. */
  level: 'error' | 'warning';
  /** Where to fix it, like `Open Columns`. */
  fix?: {label: string; onFix: () => unknown};
}

export interface ProblemsPanelProps {
  problems: readonly ProblemCard[];
  /** What was checked and is fine, like `A done column`. */
  fine: readonly string[];
}

/**
 * What is wrong with the workflow, beside the canvas (handover §6,
 * Problems): a card for each problem with its fix, then what is fine.
 */
export function ProblemsPanel({problems, fine}: ProblemsPanelProps) {
  const errors = problems.filter(p => p.level === 'error').length;
  return (
    <aside aria-label="Problems" className="flex flex-col gap-20">
      <div className="flex flex-col gap-8">
        <div className="flex items-center gap-8">
          <Icon
            icon={errors > 0 ? CircleX : CircleCheck}
            size={16}
            className={errors > 0 ? 'text-failed' : 'text-done'}
          />
          <h2 className="text-title font-semibold text-fg">Problems</h2>
          <span className="text-small text-faint">{problems.length}</span>
        </div>
        <p className="text-small text-faint">
          {errors > 0
            ? "Tasks can't run on this workflow until it's valid: Start stays off on their boards."
            : 'Tasks can run on this workflow.'}
        </p>
      </div>
      {problems.length > 0 && (
        <ul className="flex flex-col gap-8">
          {problems.map(problem => (
            <li
              key={problem.title}
              aria-label={problem.title}
              className="flex flex-col gap-6 border border-edge bg-raised px-14 py-12 select-text"
            >
              <span className="flex items-center gap-8 text-body text-fg">
                <Icon
                  icon={problem.level === 'error' ? CircleX : TriangleAlert}
                  className={
                    problem.level === 'error' ? 'text-failed' : 'text-needs-you'
                  }
                />
                {problem.title}
              </span>
              <span className="text-small text-muted">{problem.why}</span>
              {problem.fix && (
                <TextAction kind="link" onClick={problem.fix.onFix}>
                  {problem.fix.label}
                </TextAction>
              )}
            </li>
          ))}
        </ul>
      )}
      {fine.length > 0 && (
        <section aria-label="Checked and fine" className="flex flex-col gap-6">
          <h3 className="text-caption text-faint">Checked and fine</h3>
          <ul className="flex flex-col gap-6">
            {fine.map(line => (
              <li
                key={line}
                className="flex items-center gap-8 text-small text-muted"
              >
                <Icon icon={CircleCheck} size={12} className="text-done" />
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
