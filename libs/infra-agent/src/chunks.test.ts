import {describe, expect, it} from 'vite-plus/test';
import {ChunkJoiner} from './chunks';

const t1 = new Date(1000);
const t2 = new Date(2000);

describe('ChunkJoiner', () => {
  it('joins chunks of the same kind into one piece, timed at its first chunk', () => {
    const joiner = new ChunkJoiner();

    expect(
      joiner.add('message', {text: 'Hel', messageId: null}, t1),
    ).toBeNull();
    expect(joiner.add('message', {text: 'lo', messageId: null}, t2)).toBeNull();
    expect(joiner.flush()).toEqual({
      kind: 'message',
      text: 'Hello',
      messageId: null,
      at: t1,
    });
  });

  it('ends the piece when the kind changes', () => {
    const joiner = new ChunkJoiner();
    joiner.add('thought', {text: 'Hmm', messageId: null}, t1);

    const ended = joiner.add('message', {text: 'Hi', messageId: null}, t2);

    expect(ended).toEqual({
      kind: 'thought',
      text: 'Hmm',
      messageId: null,
      at: t1,
    });
    expect(joiner.flush()?.text).toBe('Hi');
  });

  it('ends the piece when a different message id starts', () => {
    const joiner = new ChunkJoiner();
    joiner.add('message', {text: 'One', messageId: 'm1'}, t1);

    const ended = joiner.add('message', {text: 'Two', messageId: 'm2'}, t2);

    expect(ended?.text).toBe('One');
    expect(joiner.flush()).toMatchObject({text: 'Two', messageId: 'm2'});
  });

  it('keeps joining when the id stays the same, or is only given later', () => {
    const joiner = new ChunkJoiner();
    joiner.add('message', {text: 'A', messageId: null}, t1);
    joiner.add('message', {text: 'B', messageId: 'm1'}, t1);

    expect(joiner.add('message', {text: 'C', messageId: 'm1'}, t2)).toBeNull();
    expect(joiner.flush()).toMatchObject({text: 'ABC', messageId: 'm1'});
  });

  it('gives nothing back for an empty piece or when nothing is in progress', () => {
    const joiner = new ChunkJoiner();
    expect(joiner.flush()).toBeNull();

    joiner.add('message', {text: '', messageId: null}, t1);
    expect(joiner.flush()).toBeNull();
  });

  it('starts fresh after a flush', () => {
    const joiner = new ChunkJoiner();
    joiner.add('message', {text: 'First', messageId: 'm1'}, t1);
    joiner.flush();

    joiner.add('message', {text: 'Second', messageId: null}, t2);

    expect(joiner.flush()).toEqual({
      kind: 'message',
      text: 'Second',
      messageId: null,
      at: t2,
    });
  });
});
