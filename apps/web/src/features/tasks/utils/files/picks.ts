// The env and files a task has, as they are picked and shown.
import type {ProjectFile, Task} from '@/lib/api';

/** What stands for Default in a list to pick from: the project's own. */
export const DEFAULT = 'default';

/** Default, then the envs or versions added. */
export function versionOptions(
  added: ReadonlyArray<{id: string; name: string}>,
): Array<{value: string; label: string}> {
  return [
    {value: DEFAULT, label: 'Default'},
    ...added.map(({id, name}) => ({value: id, label: name})),
  ];
}

/** The files with a version to pick besides Default. */
export function pickable(files: readonly ProjectFile[]): ProjectFile[] {
  return files.filter(file => file.versions.length > 0);
}

/** Who picked it, like `set by Build`. Nothing if nobody has. */
export function pickedBy(by: Task['envBy']): string | null {
  if (by === null) return null;
  const who = {
    person: 'you',
    chat: 'the chat',
    agent: by.kind === 'agent' ? by.name : '',
  }[by.kind];
  return `set by ${who}`;
}
