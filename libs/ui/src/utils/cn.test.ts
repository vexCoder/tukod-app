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

  it("knows our type scale: a size and a colour are kept, two sizes aren't", () => {
    for (const size of [
      'caption',
      'small',
      'body',
      'message',
      'heading',
      'title',
      'display',
    ]) {
      expect(cn(`text-${size}`, 'text-muted')).toBe(`text-${size} text-muted`);
    }
    expect(cn('text-small text-fg', 'text-body')).toBe('text-fg text-body');
    expect(cn('text-faint', 'text-accent')).toBe('text-accent');
  });
});
