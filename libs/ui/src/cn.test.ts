import {describe, expect, it} from 'vite-plus/test';
import {cn} from './cn';

describe('cn', () => {
  it('joins classes, leaving out the falsy ones', () => {
    expect(cn('flex', false, null, undefined, 'gap-2', {hidden: false})).toBe(
      'flex gap-2',
    );
    expect(cn(['p-2', {'font-bold': true}])).toBe('p-2 font-bold');
  });

  it('keeps the later of two classes that set the same thing', () => {
    expect(cn('p-2 text-sm', 'p-4')).toBe('text-sm p-4');
    expect(cn('bg-red-500', undefined, 'bg-blue-500')).toBe('bg-blue-500');
  });
});
