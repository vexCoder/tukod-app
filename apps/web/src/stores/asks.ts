import {useEffect, useRef} from 'react';
import {create} from 'zustand';

/** What a part of a page can be asked to do from elsewhere, like the command palette. */
export type AskedFor =
  | 'add-fact'
  | 'edit-fact'
  | 'add-label'
  | 'add-env'
  | 'add-file'
  | 'answer'
  | 'comment'
  | 'edit-item'
  | 'add-column'
  | 'add-agent'
  | 'edit-agent'
  | 'new-workflow'
  | 'new-chat'
  | 'delete-chat'
  | 'show-said'
  | 'show-part'
  | 'show-comment';

export interface Ask {
  what: AskedFor;
  /** Whose part it is for: the id of its project, task, chat or workflow. */
  of: string | null;
  /** Which one of them it is about. */
  id?: string;
  /** Words that come with it. */
  text?: string;
}

interface AsksState {
  /** What is asked for and not done yet: one thing at a time. */
  asked: Ask | null;
  ask: (ask: Ask) => void;
  /** It is being done: nothing more is asked. */
  answered: () => void;
}

/** What the page about to show is asked to do once it does. */
export const useAsks = create<AsksState>()(set => ({
  asked: null,
  ask: asked => set({asked}),
  answered: () => set({asked: null}),
}));

/** Does what was asked for once this shows, or right away if it does. */
export function useAsked(
  what: AskedFor,
  of: string | null,
  act: (ask: Ask) => void,
): void {
  const asked = useAsks(s =>
    s.asked?.what === what && s.asked.of === of ? s.asked : null,
  );
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    if (asked === null) return;
    useAsks.getState().answered();
    latest.current(asked);
  }, [asked]);
}
