import {describe, expect, it} from 'vite-plus/test';
import {saidIn} from './said';

describe('saidIn', () => {
  it.each([
    ['its text, with no note', {text: 'Hi'}, 'Hi'],
    ['no note at its end', {text: 'Hi\n\n(Q1.)', note: '(Q1.)'}, 'Hi'],
    [
      'the note’s words where the person wrote them',
      {text: '(Q1.)\n\nWhat is it?\n\n(Q1.)', note: '(Q1.)'},
      '(Q1.)\n\nWhat is it?',
    ],
    ['nothing of a picture alone', {text: '\n\n(Q1.)', note: '(Q1.)'}, ''],
    ['all of it, when the note isn’t in it', {text: 'Hi', note: 'No'}, 'Hi'],
    ['nothing, with no text', {images: []}, ''],
  ])('has %s', (_, data, said) => {
    expect(saidIn(data)).toBe(said);
  });
});
