// Settings' pages (handover §8): what each is called in the window bar, the
// faint note beside it, and which one a link opens.

/** A page of Settings, as its link names it. */
export type SettingsPage = 'agents' | 'folders' | 'appearance' | 'about';

/** Each page's title and the faint note beside it in the window bar. */
export const PAGES: Record<SettingsPage, {title: string; note: string}> = {
  agents: {
    title: 'Agents',
    note: 'the defaults every chat and named agent starts from, in every project',
  },
  folders: {title: 'Folders', note: "where tukod keeps tasks' worktrees"},
  appearance: {title: 'Appearance', note: 'for every project'},
  about: {title: 'About', note: 'tukod and its coding agents'},
};

/** The page a link names; Agents, where Settings opens, for anything else. */
export function pageOf(value: unknown): SettingsPage {
  return typeof value === 'string' && Object.hasOwn(PAGES, value)
    ? (value as SettingsPage)
    : 'agents';
}
