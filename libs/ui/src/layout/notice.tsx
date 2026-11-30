import {CircleX} from 'lucide-react';
import {Icon} from '../components/base/Icon';
import {cn} from '../utils/cn';

/** What a screen couldn't do, in one line or several; nothing when all is well. */
export type ScreenNotice =
  | string
  | readonly string[]
  | null
  | false
  | undefined;

/** The notice's lines: none when there is no notice. */
export function noticeLines(notice: ScreenNotice): readonly string[] {
  if (!notice) return [];
  return typeof notice === 'string' ? [notice] : notice;
}

/** A screen's notice, each line with its mark, read out as it shows. */
export function NoticeLines({
  notice,
  className,
}: {
  notice: ScreenNotice;
  className?: string;
}) {
  const lines = noticeLines(notice);
  if (lines.length === 0) return null;
  return (
    <div role="alert" className={cn('flex flex-col gap-2', className)}>
      {lines.map(line => (
        <p
          key={line}
          className="flex items-center gap-6 text-small text-failed transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-1"
        >
          <Icon icon={CircleX} size={12} className="shrink-0" />
          {line}
        </p>
      ))}
    </div>
  );
}
