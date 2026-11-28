import {describe, expect, it} from 'vite-plus/test';
import type {Fact} from './api';
import {groupFacts, sectionOf} from './FactsPanel';

const fact = (key: string): Fact => ({
  id: key,
  projectId: 'p1',
  key,
  label: key,
  value: '',
  tagIds: [],
  position: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

describe('sectionOf', () => {
  it('is the part of the key before the first dot, or the whole key', () => {
    expect(sectionOf('glance.language')).toBe('glance');
    expect(sectionOf('folder.v2.api')).toBe('folder');
    expect(sectionOf('summary')).toBe('summary');
  });
});

describe('groupFacts', () => {
  it('groups facts by section, in the order each section first appears', () => {
    const facts = [
      fact('summary'),
      fact('command.test'),
      fact('glance.language'),
      fact('command.build'),
    ];

    expect(groupFacts(facts)).toEqual([
      {section: 'summary', facts: [fact('summary')]},
      {
        section: 'command',
        facts: [fact('command.test'), fact('command.build')],
      },
      {section: 'glance', facts: [fact('glance.language')]},
    ]);
  });

  it('gives no groups for no facts', () => {
    expect(groupFacts([])).toEqual([]);
  });
});
