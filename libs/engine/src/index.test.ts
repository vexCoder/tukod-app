import { describe, expect, it } from 'vite-plus/test';
import { getInfo } from './index';

describe('getInfo', () => {
  it('returns the app name', () => {
    expect(getInfo().name).toBe('tukod');
  });
});
