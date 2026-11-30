import {useCallback, useEffect, useState} from 'react';

/**
 * What each of a list's watchers last told, by id. A list whose rows move
 * between groups keeps what it watches here, in watchers that stay where
 * they are, so a row that moves needn't start watching again.
 */
export function useReports<T>(): [
  reports: Readonly<Record<string, T>>,
  report: (id: string, value: T) => void,
] {
  const [reports, setReports] = useState<Record<string, T>>({});
  const report = useCallback((id: string, value: T) => {
    setReports(old =>
      JSON.stringify(old[id]) === JSON.stringify(value)
        ? old
        : {...old, [id]: value},
    );
  }, []);
  return [reports, report];
}

/** Tells `report` the value each time it renders; the same value again changes nothing. */
export function useReport<T>(
  report: (id: string, value: T) => void,
  id: string,
  value: T,
): void {
  useEffect(() => {
    report(id, value);
  });
}
