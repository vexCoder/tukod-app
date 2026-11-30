import {
  ArrowRight,
  Brain,
  CircleHelp,
  CircleX,
  Terminal,
  TriangleAlert,
} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {lineIcon} from './line-icons';

describe('lineIcon', () => {
  it('shows what the line is about', () => {
    expect(lineIcon('asks', 'needs-you')).toBe(TriangleAlert);
    expect(lineIcon('thinking', 'working')).toBe(Brain);
    expect(lineIcon('failed', 'failed')).toBe(CircleX);
    expect(lineIcon('execute', 'working')).toBe(Terminal);
  });

  it('shows a question for a note that needs you, and an arrow for any other', () => {
    expect(lineIcon('note', 'needs-you')).toBe(CircleHelp);
    expect(lineIcon('note', 'working')).toBe(ArrowRight);
  });

  it('shows none for words alone', () => {
    expect(lineIcon(null, 'quiet')).toBeUndefined();
  });
});
