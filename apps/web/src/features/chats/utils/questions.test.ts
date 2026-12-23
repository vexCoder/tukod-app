import {describe, expect, it} from 'vite-plus/test';
import type {ChatQuestion} from '@/lib/api';
import {cardOf, nextAfter} from './questions';

const AT = new Date('2026-11-30T14:04:00');

function asked(
  number: number,
  fields: Partial<ChatQuestion> = {},
): ChatQuestion {
  return {
    id: `q${number}`,
    taskId: 't1',
    taskKey: 'TUK-12',
    number,
    text: `Question ${number}`,
    options: [],
    multiple: false,
    chosenOptions: [],
    customAnswer: null,
    answeredAt: null,
    skippedAt: null,
    toldAnswer: null,
    workItemId: null,
    sessionId: 'chat',
    createdAt: AT,
    updatedAt: AT,
    ...fields,
  };
}

const answered = (number: number) =>
  asked(number, {answeredAt: AT, customAnswer: 'Yes'});
const skipped = (number: number) => asked(number, {skippedAt: AT});

describe('cardOf', () => {
  it('is the first that waits, with its place and how many are answered', () => {
    const questions = [answered(1), skipped(2), asked(3), asked(4)];

    expect(cardOf(questions, undefined)).toEqual({
      shown: questions[2],
      about: 'For TUK-12 · 1 answered',
      at: 3,
      of: 4,
      before: questions[1],
      after: questions[3],
    });
  });

  it('is the one picked, when it is there', () => {
    const questions = [answered(1), asked(2)];

    expect(cardOf(questions, {taskId: 't1', number: 1})).toMatchObject({
      shown: {number: 1},
      before: undefined,
    });
    expect(cardOf(questions, {taskId: 't2', number: 1})?.shown.number).toBe(2);
  });

  it('is nothing once none waits', () => {
    expect(cardOf([], undefined)).toBeNull();
    expect(cardOf([answered(1), skipped(2)], undefined)).toBeNull();
  });

  it('leaves out one skipped that the chat heard of, unless it is picked', () => {
    const left = asked(1, {skippedAt: AT, toldAnswer: ''});

    expect(cardOf([left, asked(2)], undefined)).toMatchObject({
      shown: {number: 2},
      about: 'For TUK-12',
      at: 1,
      of: 1,
    });
    expect(cardOf([left], undefined)).toBeNull();
    expect(cardOf([left], {taskId: 't1', number: 1})?.shown).toBe(left);
  });

  it('names every task they are on', () => {
    const other = asked(1, {taskId: 't2', taskKey: 'TUK-13'});

    expect(cardOf([asked(1), other], undefined)?.about).toBe(
      'For TUK-12, TUK-13',
    );
  });
});

describe('nextAfter', () => {
  it('is the next that waits, or else one before it', () => {
    const questions = [asked(1), asked(2), answered(3), skipped(4), asked(5)];

    expect(nextAfter(questions, asked(2))?.number).toBe(5);
    expect(nextAfter(questions, asked(5))?.number).toBe(1);
    expect(nextAfter([answered(1), asked(2)], asked(2))).toBeUndefined();
  });
});
