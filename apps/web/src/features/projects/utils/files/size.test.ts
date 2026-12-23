import {expect, it} from 'vite-plus/test';
import {sizeOf} from './size';

it.each([
  [0, '0 B'],
  [1023, '1023 B'],
  [1024, '1 KB'],
  [3482, '3.4 KB'],
  [1024 * 1024, '1 MB'],
  [10 * 1024 * 1024, '10 MB'],
])('says %i bytes as %s', (bytes, words) => {
  expect(sizeOf(bytes)).toBe(words);
});
