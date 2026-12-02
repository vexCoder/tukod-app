import {describe, expect, it} from 'vite-plus/test';
import {aboutFact, placeOf} from './where';

describe('placeOf', () => {
  it("names a project's page by its screen alone", () => {
    expect(placeOf("the project's facts")).toEqual({place: 'Facts'});
    expect(placeOf("the list of the project's tasks")).toEqual({
      place: 'Tasks',
    });
  });

  it("names a task's board or plan, on the task", () => {
    expect(placeOf("TUK-12's board")).toEqual({place: 'Board', on: 'TUK-12'});
    expect(placeOf("TUK-12's plan")).toEqual({place: 'Plan', on: 'TUK-12'});
    expect(placeOf("TUK-12's changes")).toEqual({
      place: 'Changes',
      on: 'TUK-12',
    });
  });

  it('names a work item, on its task', () => {
    expect(placeOf('W3 of TUK-12')).toEqual({place: 'W3', on: 'TUK-12'});
  });

  it('shows a view it has no name for as it reads', () => {
    expect(placeOf('somewhere new')).toEqual({place: 'somewhere new'});
  });
});

describe('aboutFact', () => {
  it('names the fact a message is about, and where the person is', () => {
    const view = aboutFact('rule.never-call-xero', "the project's overview");

    expect(view).toBe(
      "the fact rule.never-call-xero on the project's overview",
    );
    expect(placeOf(view)).toEqual({
      place: 'Overview',
      on: 'rule.never-call-xero',
      code: true,
    });
  });
});
