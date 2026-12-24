// Where the person is in the app, as the project's agent is told it with
// each message, by the route they are on.
import type {RegisteredRouter, RouteIds} from '@tanstack/react-router';

type RouteId = RouteIds<RegisteredRouter['routeTree']>;

/**
 * What a view's words name: the task and work item or place in its scope
 * shown, like TUK-12, W3 and S2, and the workflow open, like `the saved workflow "Default"`.
 */
export interface ViewNames {
  task?: string;
  item?: string;
  place?: string;
  workflow?: string;
}

/** Each route the agent is told of, as it reads. */
const VIEWS: Partial<Record<RouteId, (names: ViewNames) => string>> = {
  '/projects/$projectId/list': () => "the list of the project's tasks",
  '/projects/$projectId/tasks': () => "the project's board",
  '/projects/$projectId/overview': () => "the project's overview",
  '/projects/$projectId/facts': () => "the project's facts",
  '/projects/$projectId/labels': () => "the project's labels",
  '/projects/$projectId/folders': () => "the project's folders",
  '/projects/$projectId/env': () => "the project's envs",
  '/projects/$projectId/files': () => "the project's files",
  '/projects/$projectId/tasks/$taskId/': ({task}) => `${task}'s page`,
  '/projects/$projectId/tasks/$taskId/changes': ({task}) => `${task}'s changes`,
  '/projects/$projectId/tasks/$taskId/items/$number': ({task, item}) =>
    `${item} of ${task}`,
  '/projects/$projectId/tasks/$taskId/scope/$place': ({task, place}) =>
    `${place} of ${task}`,
  '/workflows/$workflowId': ({workflow}) =>
    `${workflow} in the workflow editor`,
};

/** Where the person is, by the route they are on. `undefined` for any other. */
export function viewOf(
  routeId: string | undefined,
  names: ViewNames = {},
): string | undefined {
  if (routeId === undefined) return undefined;
  const view = VIEWS[routeId as RouteId];
  if (!view) return undefined;
  const {
    task = 'the task',
    item = 'the work item',
    place = 'a new place in the scope',
    workflow = 'a workflow',
  } = names;
  return view({task, item, place, workflow});
}

/** The workflow open, as the chat's workflow tools name it. */
export function workflowNameOf(
  workflow: {name: string} | undefined,
): string | undefined {
  return workflow === undefined
    ? undefined
    : `the saved workflow "${workflow.name}"`;
}
