import {describe, expect, it} from 'vite-plus/test';
import {codeFor, type ErrorCodes} from './error.middleware';

class NotFoundError extends Error {}
class TakenError extends Error {}
class TakenPathError extends TakenError {}

const codes: ErrorCodes = [
  [NotFoundError, 'NOT_FOUND'],
  [TakenError, 'CONFLICT'],
];

describe('codeFor', () => {
  it("gives the code listed for the error's class", () => {
    expect(codeFor(new NotFoundError(), codes)).toBe('NOT_FOUND');
    expect(codeFor(new TakenError(), codes)).toBe('CONFLICT');
  });

  it('gives a subclass the code of the class it extends', () => {
    expect(codeFor(new TakenPathError(), codes)).toBe('CONFLICT');
  });

  it('gives null for an error nobody listed, or for no error', () => {
    expect(codeFor(new Error('disk full'), codes)).toBeNull();
    expect(codeFor('nope', codes)).toBeNull();
    expect(codeFor(undefined, codes)).toBeNull();
  });
});
