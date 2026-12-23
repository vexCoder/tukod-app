import {cn} from '../../utils/cn';
import {useHighlight} from '../../utils/use-highlight';
import {CodeText} from './CodeText';

export interface CodeLinesProps {
  code: string;
  /** Its language, like `ts`: it is coloured if tukod knows it. */
  language?: string;
  /** Lines to mark as added, from 1. */
  added?: readonly number[];
  className?: string;
}

/** Lines of code in their colours, in the person's code font. A long one scrolls sideways. */
export function CodeLines({
  code,
  language,
  added = [],
  className,
}: CodeLinesProps) {
  const lines = useHighlight(code, language ?? null);
  return (
    <pre className={cn('code-text overflow-x-auto text-fg', className)}>
      <code>
        {code.split('\n').map((line, at) => {
          const isAdded = added.includes(at + 1);
          return (
            <span
              key={`${at}:${line}`}
              data-added={isAdded ? '' : undefined}
              className="block data-added:text-done"
            >
              {line === '' ? (
                ' '
              ) : (
                <CodeText text={line} parts={isAdded ? null : lines?.[at]} />
              )}
            </span>
          );
        })}
      </code>
    </pre>
  );
}
