import {cn} from '../../utils/cn';
import {useHighlight} from '../../utils/use-highlight';
import {CodeText} from './CodeText';

export interface CodeLinesProps {
  code: string;
  /** Its language, like `ts`: it is coloured if tukod knows it. */
  language?: string;
  /** Lines to mark as added, from 1. */
  added?: readonly number[];
  /** Numbers the lines, faint, from this one on. */
  from?: number;
  /** A long line goes on under itself, in place of scrolling sideways. */
  wrap?: boolean;
  className?: string;
}

/** Lines of code in their colours, in the person's code font. A long one scrolls sideways. */
export function CodeLines({
  code,
  language,
  added = [],
  from,
  wrap = false,
  className,
}: CodeLinesProps) {
  const lines = useHighlight(code, language ?? null);
  const texts = code.split('\n');
  const digits = String((from ?? 1) + texts.length - 1).length;
  return (
    <pre
      className={cn(
        'code-text text-fg',
        wrap ? 'break-words whitespace-pre-wrap' : 'overflow-x-auto',
        className,
      )}
    >
      <code>
        {texts.map((line, at) => {
          const isAdded = added.includes(at + 1);
          return (
            <span
              key={`${at}:${line}`}
              data-added={isAdded ? '' : undefined}
              className="block data-added:text-done"
            >
              {from !== undefined && (
                // Not text of the file's, so copying the lines leaves it out.
                <span
                  aria-hidden
                  data-line-number={from + at}
                  style={{width: `${digits}ch`}}
                  className="mr-14 inline-block text-right text-faint select-none before:content-[attr(data-line-number)]"
                />
              )}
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
