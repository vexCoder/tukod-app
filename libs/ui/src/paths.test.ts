import {expect, it} from 'vite-plus/test';
import {cn as viaPath} from '@/utils/cn';
import {cn} from './utils/cn';

it('resolves `@/` to `src/`, the way copied-in components import', () => {
  expect(viaPath).toBe(cn);
});
