import {Loader} from 'lucide-react';
import {Icon} from '@tukod/ui';

/** Says the coding agents are still being started and asked what they offer. */
export function Checking() {
  return (
    <p className="flex h-row items-center gap-8 px-20 text-small text-muted">
      <Icon icon={Loader} size={12} className="motion-safe:animate-spin" />
      Checking the coding agents…
    </p>
  );
}
