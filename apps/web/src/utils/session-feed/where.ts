/** A view as a where-tag shows it: the screen, and what on it. */
export interface Place {
  place: string;
  on?: string;
  /** `on` is a key, shown mono. */
  code?: boolean;
}

/** The fact a view is about, by its key: what a message shows; a page goes unseen. */
export function factOf(view: string): string | null {
  return /^the fact (\S+) on /.exec(view)?.[1] ?? null;
}

/** The view for a message about a fact, from where the person is. */
export function aboutFact(key: string, view: string): string {
  return `the fact ${key} on ${view}`;
}

const PAGES: Record<string, string> = {
  "the list of the project's tasks": 'Tasks',
  "the project's overview": 'Overview',
  "the project's facts": 'Facts',
  "the project's labels": 'Labels',
  // As messages from before labels were called that still say it.
  "the project's tags": 'Labels',
  "the project's folders": 'Folders',
};

/**
 * Where the person was, from the view the agent is told: `TUK-12's board`
 * is the Board, on TUK-12; `W3 of TUK-12` is W3, on TUK-12.
 */
export function placeOf(view: string): Place {
  const fact = /^the fact (\S+) on (.+)$/.exec(view);
  if (fact) return {place: placeOf(fact[2]!).place, on: fact[1]!, code: true};
  const page = PAGES[view];
  if (page) return {place: page};
  const task = /^(.+)'s (board|plan|changes)$/.exec(view);
  if (task) {
    const [, on, which] = task;
    const places = {board: 'Board', plan: 'Plan', changes: 'Changes'};
    return {place: places[which as keyof typeof places], on};
  }
  const item = /^(W\d+) of (.+)$/.exec(view);
  if (item) return {place: item[1]!, on: item[2]};
  return {place: view};
}
