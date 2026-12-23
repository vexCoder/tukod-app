import {Info, Lightbulb, type LucideIcon, TriangleAlert} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** What a callout is for. */
export type CalloutKind = 'warning' | 'note' | 'tip';

const LOOK: Record<
  CalloutKind,
  {icon: LucideIcon; tone: string; label: string}
> = {
  warning: {icon: TriangleAlert, tone: 'text-needs-you', label: 'Warning'},
  note: {icon: Info, tone: 'text-muted', label: 'Note'},
  tip: {icon: Lightbulb, tone: 'text-muted', label: 'Tip'},
};

export interface CalloutProps {
  kind: CalloutKind;
  children: ReactNode;
  className?: string;
}

/**
 * Something not to be missed: its icon, and the words beside it in the
 * colour of the text around them. No box: every warning in tukod looks like
 * this.
 */
export function Callout({kind, children, className}: CalloutProps) {
  const {icon, tone, label} = LOOK[kind];
  return (
    <div
      role="note"
      aria-label={label}
      className={cn('flex items-start gap-8', className)}
    >
      {/* As tall as a line of the words, so it sits level with the first. */}
      <span className="flex h-lh shrink-0 items-center">
        <Icon icon={icon} className={tone} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-8">{children}</div>
    </div>
  );
}
