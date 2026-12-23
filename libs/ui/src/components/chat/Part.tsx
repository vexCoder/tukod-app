import {createContext, type ReactNode, useContext} from 'react';

/** The part of a chat what is drawn belongs to, by the id a search knows it by. */
const PartId = createContext<string | null>(null);

/** The parts kept open for now: what a search is on is in there. */
const Held = createContext<ReadonlySet<string>>(new Set());

/** Keeps the parts with these ids open, whatever the person chose, until they are left out again. */
export const HeldOpen = Held.Provider;

/**
 * One thing said or done in a chat, so a search can find it once it is
 * drawn: its text has `data-part`, and what it opens to has `detailOf` that.
 */
export function Part({id, children}: {id: string; children: ReactNode}) {
  return <PartId.Provider value={id}>{children}</PartId.Provider>;
}

/** The id of what a part opens to. */
export const detailOf = (id: string) => `${id} detail`;

/** The part this draws, if it is one, and whether it is kept open for now. */
export function usePart(): {id: string | undefined; held: boolean} {
  const id = useContext(PartId) ?? undefined;
  const open = useContext(Held);
  return {id, held: id !== undefined && open.has(id)};
}
