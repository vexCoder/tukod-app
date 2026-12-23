// Which of the searches on the page Ctrl+F opens.

/** A part of the page with a search of its own. */
export interface SearchArea {
  /** What is in it: a press or a key in there is in this area. */
  root: () => Element | null;
  /** It is searched when no area was used yet. */
  first: boolean;
  open: () => void;
}

const areas = new Set<SearchArea>();
/** The one last clicked or typed in. */
let used: SearchArea | null = null;

function onUse({target}: Event): void {
  if (!(target instanceof Node)) return;
  for (const area of areas) {
    if (area.root()?.contains(target)) used = area;
  }
}

function onKeyDown(event: KeyboardEvent): void {
  onUse(event);
  if (event.key.toLowerCase() !== 'f' || event.shiftKey || event.altKey) return;
  if (!event.ctrlKey && !event.metaKey) return;
  const all = [...areas];
  const area = used ?? all.find(a => a.first) ?? all[0];
  if (!area) return;
  event.preventDefault();
  area.open();
}

/** Makes Ctrl+F search this area when it is the one in use, until it is taken back. */
export function addSearchArea(area: SearchArea): () => void {
  if (areas.size === 0) {
    document.addEventListener('pointerdown', onUse, true);
    document.addEventListener('keydown', onKeyDown, true);
  }
  areas.add(area);
  return () => {
    areas.delete(area);
    if (used === area) used = null;
    if (areas.size > 0) return;
    document.removeEventListener('pointerdown', onUse, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };
}
