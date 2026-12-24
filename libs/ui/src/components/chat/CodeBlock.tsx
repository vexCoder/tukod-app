import {Button} from '@ui-sdk/react/button';
import {Check, Copy} from 'lucide-react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {CodeLines} from '../code/CodeLines';

export interface CodeBlockProps {
  code: string;
  /** Its language, like `ts`, faint in its head: its code is in colours. */
  language?: string;
  /** What its head says in place of the language, like `output`. */
  label?: string;
  /** The file it is from, like `src/google-client.ts`. */
  path?: string;
  /** Lines to mark as added, from 1. */
  added?: readonly number[];
  /** Numbers the lines, faint, from this one on. Copying leaves them out. */
  from?: number;
  /** A long line goes on under itself, in place of scrolling sideways. */
  wrap?: boolean;
  className?: string;
}

/** Code in a message: its language and file in a head, a copy button, and the lines. */
export function CodeBlock({
  code,
  language,
  label = language,
  path,
  added,
  from,
  wrap,
  className,
}: CodeBlockProps) {
  return (
    <figure className={cn('my-6 bg-code select-text', className)}>
      <CodeHead label={label} path={path} copies={code} />
      <CodeLines
        code={code}
        language={language}
        added={added}
        from={from}
        wrap={wrap}
        className="px-10 py-8"
      />
    </figure>
  );
}

/** What a block of code is, at its top, with what copies it. */
export function CodeHead({
  label,
  path,
  copies,
}: {
  label?: string;
  path?: string;
  /** What its button copies. */
  copies: string;
}) {
  const [copied, setCopied] = useState(false);
  const says = copied ? 'Copied' : 'Copy code';
  return (
    <figcaption className="flex items-center gap-8 px-10 pt-6 font-mono text-caption">
      {label && <span className="text-faint">{label}</span>}
      {path && <span className="truncate text-muted">{path}</span>}
      <span className="flex-1" />
      <Button
        aria-label={says}
        title={says}
        onClick={async () => {
          await navigator.clipboard.writeText(copies);
          setCopied(true);
        }}
        className="inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
      >
        <Icon icon={copied ? Check : Copy} size={12} />
      </Button>
    </figcaption>
  );
}
