// What is typed in the command palette: words, and maybe a task's key.

export interface Typed {
  /** The task named by its key, like `TUK-14`. */
  key: string | null;
  /** The rest of what is typed. */
  rest: string;
}

/** `TUK-14 move` is something to do to TUK-14. */
export function typedIn(words: string): Typed {
  const said = words.trim();
  const [, key, rest = ''] =
    /^([a-z][a-z0-9]*-[1-9]\d*)(?:\s+(.*))?$/i.exec(said) ?? [];
  return key === undefined
    ? {key: null, rest: said}
    : {key: key.toUpperCase(), rest: rest.trim()};
}
