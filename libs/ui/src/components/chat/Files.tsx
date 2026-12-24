import {Button} from '@ui-sdk/react/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import {Tooltip, TooltipContent, TooltipTrigger} from '@ui-sdk/react/tooltip';
import {File, X} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {useSidewaysScroll} from '../../layout/use-sideways-scroll';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {PANEL, SCRIM} from '../overlays/Dialog';

/** A file as a tile shows it. */
export interface ShownFile {
  id: string;
  name: string;
  /** Its kind, like `pdf` or `log`. Left out for one its name doesn't say. */
  kind?: string;
  /** What it looks like, for a picture. */
  preview?: string;
}

const TILE =
  'group relative flex h-80 w-64 shrink-0 cursor-default items-center justify-center overflow-hidden border border-edge bg-raised outline-none hover:border-strong focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink';

/** What a tile shows: the picture itself, or what kind of file it is. */
function Face({file: {name, kind, preview}}: {file: ShownFile}) {
  if (preview !== undefined) {
    return (
      <img
        src={preview}
        alt={name}
        // A drag moves the row, not a copy of the picture.
        draggable={false}
        className="size-full object-cover"
      />
    );
  }
  if (kind === undefined) {
    return <Icon icon={File} size={16} className="text-muted" />;
  }
  return (
    <span className="max-w-full truncate px-4 font-mono text-small text-muted uppercase">
      {kind}
    </span>
  );
}

/** Tiles in one row, which the wheel or a drag moves when they don't fit. */
function Row({
  files,
  tile,
  className,
}: {
  files: readonly ShownFile[];
  /** A file's tile, which its name shows over. */
  tile: (file: ShownFile) => ReactNode;
  className?: string | undefined;
}) {
  const row = useRef<HTMLUListElement>(null);
  useSidewaysScroll(row, {anywhere: true});
  const count = files.length;
  const before = useRef(count);
  useEffect(() => {
    // One just added comes into view.
    if (count > before.current && row.current) {
      row.current.scrollLeft = row.current.scrollWidth;
    }
    before.current = count;
  }, [count]);
  return (
    <ul
      ref={row}
      aria-label="Files"
      className={cn(
        'flex gap-6 overflow-x-auto select-none [scrollbar-width:none] data-pulling:cursor-grabbing data-pulling:*:pointer-events-none',
        className,
      )}
    >
      {files.map(file => (
        <li key={file.id} className="flex shrink-0">
          <Tooltip delay={0} type="description">
            {tile(file)}
            <TooltipContent className="z-50 max-w-320 truncate border border-edge bg-raised px-8 py-4 text-small text-fg shadow-menu">
              {file.name}
            </TooltipContent>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

/** The files waiting to be sent. Each can be taken off again. */
export function WaitingFiles({
  files,
  onRemove,
}: {
  files: readonly ShownFile[];
  onRemove?: ((id: string) => void) | undefined;
}) {
  return (
    <Row
      files={files}
      tile={file => (
        <TooltipTrigger
          render={<div />}
          role="group"
          aria-label={file.name}
          className={TILE}
        >
          <Face file={file} />
          {onRemove && (
            <Button
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(file.id)}
              className="absolute top-4 right-4 flex size-20 cursor-default items-center justify-center border border-edge bg-raised text-muted opacity-0 outline-none group-hover:opacity-100 hover:text-fg focus-visible:text-fg focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-accent-ink"
            >
              <Icon icon={X} size={12} />
            </Button>
          )}
        </TooltipTrigger>
      )}
    />
  );
}

export interface FilesProps {
  files: readonly ShownFile[];
  /** Shows one that isn't a picture in its folder. */
  onOpen?: (id: string) => void;
  className?: string;
}

/**
 * The files sent with a message or comment. A picture opens full size over
 * the page, any other file in its folder.
 */
export function Files({files, onOpen, className}: FilesProps): ReactNode {
  const [open, setOpen] = useState<ShownFile | null>(null);
  if (files.length === 0) return null;
  return (
    <>
      <Row
        files={files}
        className={className}
        tile={file => (
          <TooltipTrigger
            aria-label={
              file.preview === undefined
                ? `Show ${file.name} in its folder`
                : `Open ${file.name}`
            }
            onClick={() =>
              file.preview === undefined ? onOpen?.(file.id) : setOpen(file)
            }
            className={TILE}
          >
            <Face file={file} />
          </TooltipTrigger>
        )}
      />
      <Dialog
        open={open !== null}
        onOpenChange={next => {
          if (!next) setOpen(null);
        }}
      >
        <DialogBackdrop className={SCRIM} />
        <DialogContent className={cn(PANEL, 'max-w-[calc(100vw-64px)]')}>
          <div className="flex items-center gap-8 px-14 py-8">
            <DialogTitle className="min-w-0 flex-1 truncate text-small text-muted">
              {open?.name}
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
              src={open.preview}
              alt={open.name}
              className="min-h-0 max-w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
