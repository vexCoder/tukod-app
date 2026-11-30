import {describe, expect, it} from 'vite-plus/test';
import {isActive} from './task-status';

describe('isActive', () => {
  it('is a task being planned or worked on', () => {
    expect(isActive({status: 'planning'})).toBe(true);
    expect(isActive({status: 'in_progress'})).toBe(true);
    expect(isActive({status: 'done'})).toBe(false);
    expect(isActive({status: 'approved'})).toBe(false);
    expect(isActive({status: 'cancelled'})).toBe(false);
  });
});
