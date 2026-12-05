import {Button} from '@ui-sdk/react/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import {X} from 'lucide-react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {PANEL, SCRIM} from '../overlays/Dialog';

export interface PicturesProps {
  /** Each picture's source, like a `data:` URL. */
  sources: readonly string[];
  className?: string;
}

/**
 * The pictures sent with a message or comment, small, in a row. One opens
 * full size over the page.
 */
export function Pictures({sources, className}: PicturesProps) {
  const [open, setOpen] = useState<number | null>(null);
  if (sources.length === 0) return null;
  return (
    <>
      <ul
        aria-label="Pictures"
        className={cn('flex flex-wrap gap-6', className)}
      >
        {sources.map((source, at) => (
          <li key={at}>
            <Button
              aria-label={`Open picture ${at + 1}`}
              onClick={() => setOpen(at)}
              className="block cursor-default outline-none focus-visible:outline-1 focus-visible:outline-accent-ink"
            >
              <img
                src={source}
                alt={`Picture ${at + 1}`}
                className="max-h-160 max-w-240 border border-line object-contain"
              />
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={open !== null}
        onOpenChange={next => {
          if (!next) setOpen(null);
        }}
      >
        <DialogBackdrop className={SCRIM} />
        <DialogContent className={cn(PANEL, 'max-w-[calc(100vw-64px)]')}>
          <div className="flex items-center gap-8 px-14 py-8">
            <DialogTitle className="flex-1 text-small text-muted">
              Picture {(open ?? 0) + 1}
            </DialogTitle>
            <DialogClose
              aria-label="Close"
              className="inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
            >
              <Icon icon={X} size={12} />
            </DialogClose>
          </div>
          {open !== null && (
            <img
              src={sources[open]}
              alt={`Picture ${open + 1}`}
              className="min-h-0 max-w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
