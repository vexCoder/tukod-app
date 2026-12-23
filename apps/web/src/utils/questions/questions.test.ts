import {describe, expect, it} from 'vite-plus/test';
import type {Question} from '@/lib/api';
import {formOf, givenOf} from './questions';

const AT = new Date('2026-11-30T14:04:00');

const scopes: Question = {
  id: 'q2',
  taskId: 't1',
  number: 2,
  text: 'Which scopes do we ask for?',
  options: [
    {label: 'openid email profile', description: 'Sign-in only.'},
    {label: 'plus calendar', description: null},
  ],
  multiple: false,
  chosenOptions: [],
  customAnswer: null,
  answeredAt: null,
  skippedAt: null,
  toldAnswer: null,
  workItemId: null,
  sessionId: null,
  createdAt: AT,
  updatedAt: AT,
};

describe('formOf', () => {
  it('is the question’s words and options, with no answer while it is open', () => {
    expect(formOf(scopes)).toEqual({
      number: 2,
      text: 'Which scopes do we ask for?',
      multiple: false,
      options: [
        {label: 'openid email profile', description: 'Sign-in only.'},
        {label: 'plus calendar'},
      ],
    });
  });

  it('has the answer it was given, to change', () => {
    expect(
      formOf({...scopes, chosenOptions: [1], answeredAt: AT}).answer,
    ).toEqual({chosen: [1], words: ''});
  });
});

describe('givenOf', () => {
  it('has only what was given', () => {
    expect(givenOf({chosen: [1], words: ''})).toEqual({options: [1]});
    expect(givenOf({chosen: [], words: 'Later'})).toEqual({text: 'Later'});
  });
});
