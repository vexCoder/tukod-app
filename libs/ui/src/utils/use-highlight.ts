import {useEffect, useState} from 'react';
import {type CodeLine, highlight} from './highlight';

/**
 * The code's lines in coloured parts, once read. While changed code is read
 * again they are the ones from before, so a line is only drawn in them if it
 * still says the same (see CodeText). `null` while there are none.
 */
export function useHighlight(
  code: string | null,
  language: string | null,
): readonly CodeLine[] | null {
  const [lines, setLines] = useState<readonly CodeLine[] | null>(null);
  useEffect(() => {
    let current = true;
    const read =
      code === null || language === null
        ? Promise.resolve(null)
        : highlight(code, language);
    void read.then(next => {
      if (current) setLines(next);
    });
    return () => {
      current = false;
    };
  }, [code, language]);
  return lines;
}
