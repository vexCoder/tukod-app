import {describe, expect, it} from 'vite-plus/test';
import {base64Of, kindOf, sentFilesOf, sizeOf} from './sent-files';

describe('sentFilesOf', () => {
  it('reads the files an event says it carried, leaving out anything else', () => {
    const plan = {name: 'plan.pdf', path: 'C:\\sent\\plan.pdf', size: 3};

    expect(
      sentFilesOf({text: 'hi', files: [plan, {name: 'half.pdf'}, 'x', null]}),
    ).toEqual([plan]);
    expect(sentFilesOf({text: 'hi'})).toEqual([]);
    expect(sentFilesOf({files: 'nope'})).toEqual([]);
  });
});

describe('kindOf', () => {
  it('is the end of the name, if it has one that says a kind', () => {
    expect(kindOf('Plan.PDF')).toBe('pdf');
    expect(kindOf('a.test.ts')).toBe('ts');
    expect(kindOf('LICENSE')).toBeUndefined();
    expect(kindOf('.env')).toBeUndefined();
    expect(kindOf('Meeting. Tuesday notes')).toBeUndefined();
  });
});

describe('sizeOf', () => {
  it('says a size in bytes, KB or MB', () => {
    expect(sizeOf(900)).toBe('900 B');
    expect(sizeOf(18_400)).toBe('18 KB');
    expect(sizeOf(1_258_291)).toBe('1.2 MB');
    expect(sizeOf(52_428_800)).toBe('50 MB');
    // Never 1024 KB.
    expect(sizeOf(1_048_570)).toBe('1 MB');
  });
});

describe('base64Of', () => {
  it('is what is in the file, nothing for an empty one', async () => {
    expect(await base64Of(new File([new Uint8Array([1, 2, 3])], 'a'))).toBe(
      'AQID',
    );
    expect(await base64Of(new File([], 'empty.txt'))).toBe('');
  });
});
