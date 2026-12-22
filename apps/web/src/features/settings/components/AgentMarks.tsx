import {cn, Icon} from '@tukod/ui';
import {CircleDashed} from 'lucide-react';
import type {ReactNode} from 'react';
import type {CodingAgent} from '@/lib/api';

const STATES: Record<CodingAgent['status'], {label: string; mark: ReactNode}> =
  {
    ready: {label: 'Signed in', mark: <span className="size-6 bg-done" />},
    login: {
      label: 'Not signed in',
      mark: <span className="size-6 bg-needs-you" />,
    },
    missing: {
      label: 'Not installed',
      mark: <Icon icon={CircleDashed} size={12} className="text-faint" />,
    },
    failed: {
      label: "Couldn't start",
      mark: <span className="size-6 bg-failed" />,
    },
  };

/** Whether the agent can run: signed in, not signed in, not installed. */
export function SignInState({
  status,
  className,
}: {
  status: CodingAgent['status'];
  className?: string;
}) {
  const {label, mark} = STATES[status];
  return (
    <span
      className={cn(
        'flex shrink-0 items-center gap-6 text-small text-muted',
        className,
      )}
    >
      {mark}
      {label}
    </span>
  );
}
