import {Button} from '@ui-sdk/react/button';
import {Check, Copy} from 'lucide-react';
import {useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

export interface CodeBlockProps {
  code: string;
  /** Its language, like `ts`, faint in its head. */
  language?: string;
  /** The file it is from, like `src/google-client.ts`. */
  path?: string;
  /** Lines to mark as added, from 1. */
  added?: readonly number[];
  className?: string;
}

/** Code in a message: its language and file in a head, a copy button, and the lines. */
export function CodeBlock({
  code,
  language,
  path,
  added = [],
  className,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  return (
    <figure className={cn('my-6 bg-code', className)}>
      <figcaption className="flex items-center gap-8 px-10 pt-6 font-mono text-caption">
        {language && <span className="text-faint">{language}</span>}
        {path && <span className="truncate text-muted">{path}</span>}
        <span className="flex-1" />
        <Button
          aria-label={copied ? 'Copied' : 'Copy code'}
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
          }}
          className="inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
        >
          <Icon icon={copied ? Check : Copy} size={12} />
        </Button>
      </figcaption>
      <pre className="overflow-x-auto px-10 py-8 font-mono text-small text-fg-soft">
        <code>
          {code.split('\n').map((line, at) => (
            <span
              key={`${at}:${line}`}
              data-added={added.includes(at + 1) ? '' : undefined}
              className="block data-added:text-done"
            >
              {line || ' '}
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}
