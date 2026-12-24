import {Button} from '@ui-sdk/react/button';
import {FileText} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/** A file as a tile shows it. */
export interface ShownFile {
  id: string;
  name: string;
  /** Its size, like `1.2 MB`. */
  size: string;
  /** Its kind, like `png` or `log`. Left out for one its name doesn't say. */
  kind?: string;
  /** A picture of it, for an image. */
  preview?: string;
}

/** A file's look and words: what it is of, its name, its size and its kind. */
export function FileFace({
  file: {name, size, kind, preview},
}: {
  file: ShownFile;
}) {
  return (
    <>
      {preview ? (
        <img src={preview} alt="" className="size-28 shrink-0 object-cover" />
      ) : (
        <span className="flex size-28 shrink-0 items-center justify-center bg-sheet text-muted">
          <Icon icon={FileText} />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-1 text-left">
        <span title={name} className="max-w-200 truncate text-small text-fg">
          {name}
        </span>
        <span className="font-mono text-caption text-faint">
          {kind === undefined ? size : `${size} · ${kind}`}
        </span>
      </span>
    </>
  );
}

/** A tile of a file, with what can be done with it after its words. */
export const FILE_TILE = 'flex items-center gap-8 bg-raised py-4 pr-8 pl-4';

export interface FilesProps {
  files: readonly ShownFile[];
  /** Shows one in its folder. */
  onOpen: (id: string) => void;
  className?: string;
}

/** The files sent with a message or comment, but its pictures, in a row. */
export function Files({files, onOpen, className}: FilesProps): ReactNode {
  if (files.length === 0) return null;
  return (
    <ul aria-label="Files" className={cn('flex flex-wrap gap-6', className)}>
      {files.map(file => (
        <li key={file.id} className="max-w-full min-w-0">
          <Button
            aria-label={`Show ${file.name} in its folder`}
            title="Show in its folder"
            onClick={() => onOpen(file.id)}
            className={cn(
              FILE_TILE,
              'max-w-full cursor-default border border-line outline-none hover:border-edge focus-visible:outline-1 focus-visible:outline-accent-ink',
            )}
          >
            <FileFace file={file} />
          </Button>
        </li>
      ))}
    </ul>
  );
}
