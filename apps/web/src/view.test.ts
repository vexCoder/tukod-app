import {describe, expect, it} from 'vite-plus/test';
import {viewOf} from './view';

describe('viewOf', () => {
  it('names where the person is, by the route they are on', () => {
    expect(viewOf('/')).toBe('the list of projects');
    expect(viewOf('/projects/$projectId')).toBe(
      "the project's details: its facts, tags and folders",
    );
  });

  it('names nothing for a route it has no name for, or none', () => {
    expect(viewOf('__root__')).toBeUndefined();
    expect(viewOf('/nope')).toBeUndefined();
    expect(viewOf(undefined)).toBeUndefined();
  });
});
