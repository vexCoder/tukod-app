import type {ProjectRecord, TaskRecord} from '@tukod/infra-db';

/**
 * The text with each `{name}` in it replaced by its value. A name it has no
 * value for is left as it is, so a Send never fails over a blank.
 */
export function fillTemplate(
  text: string,
  values: Record<string, string>,
): string {
  return text.replace(/\{([^{}]*)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? (values[name] as string) : whole,
  );
}

/** Text as it goes in a branch name: lower case, words joined by hyphens. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The blanks a task and its project fill in. */
export function taskValues(
  project: ProjectRecord,
  task: TaskRecord,
): Record<string, string> {
  return {
    'project.key': project.key,
    'project.name': project.name,
    'task.key': `${project.key}-${task.number}`,
    'task.title': task.title,
    'task.type': task.type,
    'task.slug': slug(task.title),
  };
}
