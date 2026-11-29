// Where the person is in the app, as the project's agent is told it with
// each message, by the route they are on.
import type {RegisteredRouter, RouteIds} from '@tanstack/react-router';

type RouteId = RouteIds<RegisteredRouter['routeTree']>;

/** Each route the agent is told of, as it reads. */
const VIEWS: Partial<Record<RouteId, string>> = {
  '/': 'the list of projects',
  '/projects/$projectId': "the project's details: its facts, tags and folders",
};

/** Where the person is, by the route they are on. `undefined` for any other. */
export function viewOf(routeId: string | undefined): string | undefined {
  return routeId === undefined ? undefined : VIEWS[routeId as RouteId];
}
