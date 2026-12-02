import {CircleCheck, CircleX, LoaderCircle, TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {KIND_FILL, type NodeKind} from './kinds';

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
              className="flex flex-col gap-6 border border-edge bg-raised px-14 py-12"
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

/** One step a work item's run took, or the one it is at now. */
export interface RunStep {
  /** When, like `14:02`; `now` for where it is. */
  time: string;
  /** The kind of node it was, or `now`. */
  kind: NodeKind | 'now';
  /** Like `Column is: In progress`. */
  name: string;
  /** What happened there. */
  detail?: string;
}

export interface RunPanelProps {
  /** The work item's number and title, like `W2` and `Users table`. */
  number: string;
  title: string;
  /** The column it is in. */
  column?: {name: string; color: ColumnColor};
  /** What a run is, faint under its head. */
  note: string;
  steps: readonly RunStep[];
  /** What comes next, faint at the end. */
  next?: string;
  /** Between its note and its steps, like a stopped loop's question. */
  children?: ReactNode;
}

/**
 * A followed work item's run, beside the canvas (handover §6, Following an
 * item): the item and its column, then each step its run took.
 */
export function RunPanel({
  number,
  title,
  column,
  note,
  steps,
  next,
  children,
}: RunPanelProps) {
  return (
    <aside aria-label={`${number} ${title}`} className="flex flex-col gap-20">
      <div className="flex flex-col gap-8">
        <div className="flex flex-wrap items-center gap-8">
          <h2 className="min-w-0 text-title font-semibold text-fg">
            {number} {title}
          </h2>
          {column && (
            <span className="inline-flex items-center gap-6 border border-edge px-8 py-1">
              <ColumnMark color={column.color}>{column.name}</ColumnMark>
            </span>
          )}
        </div>
        <p className="text-small text-faint">{note}</p>
      </div>
      {children}
      {steps.length > 0 && (
        <ol aria-label="Its run" className="flex flex-col">
          {steps.map((step, at) => (
            <li
              key={`${at}:${step.name}`}
              className="flex items-start gap-10 py-6"
            >
              <span
                className={cn(
                  'w-34 shrink-0 pt-2 font-mono text-caption',
                  step.kind === 'now' ? 'text-working' : 'text-faint',
                )}
              >
                {step.time}
              </span>
              <span
                aria-hidden
                className="flex h-16 w-12 shrink-0 items-center justify-center"
              >
                {step.kind === 'now' ? (
                  <Icon
                    icon={LoaderCircle}
                    size={12}
                    className="text-working motion-safe:animate-spin-slow"
                  />
                ) : (
                  <span className={cn('size-6', KIND_FILL[step.kind])} />
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-body text-fg-soft">{step.name}</span>
                {step.detail && (
                  <span className="text-small text-faint">{step.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {next && <p className="text-small text-faint">{next}</p>}
    </aside>
  );
}

/** One round of a stopped loop. */
export interface LoopRound {
  /** Like `round 1`. */
  label: string;
  text: string;
}

export interface LoopRoundsProps {
  rounds: readonly LoopRound[];
}

/** Each round of a stopped loop, the last one in orange (handover §6, The loop stop). */
export function LoopRounds({rounds}: LoopRoundsProps) {
  if (rounds.length === 0) return null;
  return (
    <ol aria-label="Rounds" className="flex flex-col gap-4">
      {rounds.map((round, at) => (
        <li key={round.label} className="flex items-baseline gap-8">
          <span
            className={cn(
              'w-56 shrink-0 font-mono text-caption',
              at === rounds.length - 1 ? 'text-needs-you' : 'text-faint',
            )}
          >
            {round.label}
          </span>
          <span className="min-w-0 truncate text-small text-fg-soft">
            {round.text}
          </span>
        </li>
      ))}
    </ol>
  );
}
