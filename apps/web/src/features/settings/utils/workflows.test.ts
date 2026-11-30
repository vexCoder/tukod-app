import {describe, expect, it} from 'vite-plus/test';
import {workflowsHint} from './workflows';

describe('workflowsHint', () => {
  it('names the first saved as the one new tasks copy, and the other', () => {
    expect(workflowsHint(['Default', 'Review heavy'])).toBe(
      'New tasks copy their board from the first saved one, Default. Review heavy is the other.',
    );
  });

  it('names every other one after the first', () => {
    expect(workflowsHint(['Default', 'Review heavy', 'Docs', 'Spike'])).toBe(
      'New tasks copy their board from the first saved one, Default. Review heavy, Docs and Spike are the others.',
    );
  });

  it('names the only one saved', () => {
    expect(workflowsHint(['Default'])).toBe(
      'New tasks copy their board from the only one saved, Default.',
    );
  });

  it('says new tasks get no board with none saved', () => {
    expect(workflowsHint([])).toBe('None is saved, so new tasks get no board.');
  });
});
