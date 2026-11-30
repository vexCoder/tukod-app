// The window bar is drawn once, by the app's frame, but what is at its start
// and its screen's own cells belong to the screen shown. A screen puts them
// there with <ScreenBar>, which keeps them next to the state they use.
import {createContext, useContext, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

interface Slots {
  start: HTMLElement | null;
  cells: HTMLElement | null;
  setStart: (element: HTMLElement | null) => void;
  setCells: (element: HTMLElement | null) => void;
}

const SlotsContext = createContext<Slots | null>(null);

function useSlots(): Slots {
  const slots = useContext(SlotsContext);
  if (!slots) throw new Error('<ScreenBar> is only inside the app frame.');
  return slots;
}

export function BarSlots({children}: {children: ReactNode}) {
  const [start, setStart] = useState<HTMLElement | null>(null);
  const [cells, setCells] = useState<HTMLElement | null>(null);
  return (
    <SlotsContext.Provider value={{start, cells, setStart, setCells}}>
      {children}
    </SlotsContext.Provider>
  );
}

/** Where a screen's title, filters or way back go, at the bar's start. */
export function BarStartSlot() {
  const {setStart} = useSlots();
  return <div ref={setStart} className="flex min-w-0 items-center gap-8" />;
}

/** Where a screen's own cells go, before the chat's toggle. */
export function BarCellsSlot() {
  const {setCells} = useSlots();
  return <div ref={setCells} className="flex" />;
}

export interface ScreenBarProps {
  /** At the bar's start: a title, a board's filters, or the way back. */
  children?: ReactNode;
  /** The screen's own cells, like Start or New task. */
  cells?: ReactNode;
}

/** What the screen shown puts in the window bar. */
export function ScreenBar({children, cells}: ScreenBarProps) {
  const {start, cells: cellsAt} = useSlots();
  return (
    <>
      {start && children && createPortal(children, start)}
      {cellsAt && cells && createPortal(cells, cellsAt)}
    </>
  );
}
