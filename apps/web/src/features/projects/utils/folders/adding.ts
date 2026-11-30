// Adding one of a project's other folders.
import type {Project} from '@/lib/api';

/** A path as compared: no spaces or slashes at its end, in either slash, any case. */
function same(a: string, b: string): boolean {
  const clean = (path: string) =>
    path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return clean(a) === clean(b);
}

/**
 * Why a folder can't be added to the project's other folders: it is the
 * repo's own folder, or one of them already. `null` when it can.
 */
export function folderRefusal(
  project: Pick<Project, 'path' | 'folders'>,
  folder: string,
): string | null {
  if (same(folder, project.path)) {
    return 'That is the project’s own folder; Claude Code starts there.';
  }
  if (project.folders.some(other => same(folder, other))) {
    return 'It is one of the project’s folders already.';
  }
  return null;
}
