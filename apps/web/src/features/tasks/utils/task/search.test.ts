import {describe, expect, it} from 'vite-plus/test';
import type {ActivityEntry} from './activity';
import type {AsksNow} from './asks';
import {question} from '../../testing/records';
import {partsOfQuestion, partsOfSteps} from './search';

const at = new Date('2026-11-30T14:04:00');
const words = (markdown: string) => markdown.replaceAll('*', '');

const NOW: AsksNow = {readOnly: false, questions: [], waiting: []};

const parts = (...entries: ActivityEntry[]) =>
  partsOfSteps([{id: 's1', entries}], words, NOW);

describe('partsOfSteps', () => {
  it('has the steps from the top, each in its own order', () => {
    const said = (id: string): ActivityEntry => ({
      kind: 'said',
      id,
      author: 'You',
      mine: true,
      text: id,
      at,
    });

    expect(
      partsOfSteps(
        [
          {id: 'c3', entries: [said('c3'), said('c4')]},
          {id: 'c1', entries: [said('c1')]},
        ],
        words,
        NOW,
      ).map(p => p.id),
    ).toEqual(['c3', 'c4', 'c1']);
  });

  it('has all of what the workflow sent in what its line opens to', () => {
    expect(
      parts({
        kind: 'sent',
        id: 'p1',
        at,
        to: 'Build',
        text: 'Do **it**. Then stop.',
        fresh: false,
      }),
    ).toEqual([
      {id: 'p1', text: 'Workflow → Build', inside: []},
      {id: 'p1 detail', text: 'Do it. Then stop.', inside: ['p1']},
    ]);
  });

  it('has what a finished work item’s agent says it did', () => {
    expect(
      parts({
        kind: 'event',
        id: 'e1',
        at,
        event: {
          type: 'item_finished',
          number: 2,
          title: 'Callback route',
          outcome: 'It checks the **state**.',
        },
      }),
    ).toEqual([
      {id: 'e1', text: 'Done with\nW2\nCallback route', inside: []},
      {id: 'e1 detail', text: 'It checks the state.', inside: ['e1']},
    ]);
  });

  it('has what an agent said and did', () => {
    expect(
      parts({
        kind: 'agent',
        id: 'run-1',
        author: 'Build',
        sessionId: 's1',
        draft: null,
        events: [
          {
            id: 'm1',
            sessionId: 's1',
            seq: 1,
            type: 'message',
            data: {text: 'It is **in**.'},
            createdAt: at,
            workItemId: null,
          },
        ],
      }),
    ).toEqual([{id: 'm1', text: 'It is in.', inside: []}]);
  });
});

describe('partsOfQuestion', () => {
  it('has what it asks, and its options in a part of their own', () => {
    expect(
      partsOfQuestion(
        question({
          number: 1,
          id: 'q1',
          text: 'Where?',
          options: [
            {label: 'Here', description: 'Close by'},
            {label: 'There', description: null},
          ],
        }),
      ),
    ).toEqual([
      {id: 'waits-q1', text: 'Where?', inside: []},
      {
        id: 'waits-q1 detail',
        text: 'Here\nClose by\nThere',
        inside: ['waits-q1'],
      },
    ]);
  });
});
