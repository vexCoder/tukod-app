import {describe, expect, it} from 'vite-plus/test';
import type {Fact} from '@/lib/api';
import {
  byName,
  removeNote,
  renameHint,
  labelLine,
  usageOf,
  withoutLabel,
} from './usage';

const fact = (key: string, label: string, labelIds: string[]): Fact => ({
  id: key,
  projectId: 'p1',
  key,
  label,
  value: '',
  labelIds,
  position: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

describe('byName', () => {
  it('sorts by name, ignoring case, leaving the list as it was', () => {
    const labels = [{name: 'ui'}, {name: 'API'}, {name: 'auth'}, {name: 'db'}];

    expect(byName(labels).map(t => t.name)).toEqual([
      'API',
      'auth',
      'db',
      'ui',
    ]);
    expect(labels.map(t => t.name)).toEqual(['ui', 'API', 'auth', 'db']);
  });
});

describe('usageOf', () => {
  it('is the facts with the label, in their order, and how many work items have it', () => {
    const rule = fact('rule.no-xero', 'Never call Xero', ['api', 'db']);
    const folder = fact('folder.routers', 'src/api/routers', ['api']);
    const other = fact('glance.language', 'Language', ['ui']);

    expect(
      usageOf(
        'api',
        [rule, other, folder],
        [{labelIds: ['api']}, {labelIds: []}, {labelIds: ['db', 'api']}],
      ),
    ).toEqual({facts: [rule, folder], workItems: 2});
    expect(usageOf('auth', [rule], [{labelIds: ['api']}])).toEqual({
      facts: [],
      workItems: 0,
    });
  });
});

describe('withoutLabel', () => {
  it('takes the label off, keeping its other labels in order', () => {
    const item = {id: 'w1', labelIds: ['api', 'auth', 'db']};

    expect(withoutLabel(item, 'auth')).toEqual({
      id: 'w1',
      labelIds: ['api', 'db'],
    });
    expect(item.labelIds).toEqual(['api', 'auth', 'db']);
  });

  it('gives the same one back when it doesn’t have the label', () => {
    const item = {id: 'w1', labelIds: ['api']};

    expect(withoutLabel(item, 'db')).toBe(item);
  });
});

describe('labelLine', () => {
  it('names the facts the label is on', () => {
    expect(
      labelLine({
        facts: [
          fact('rule.no-xero', 'Never call Xero', []),
          fact('folder.routers', 'src/api/routers', []),
        ],
        workItems: 3,
      }),
    ).toBe('Never call Xero · src/api/routers');
    expect(labelLine({facts: [], workItems: 2})).toBe('');
  });
});

describe('renameHint', () => {
  it('says what keeps the label under its new name', () => {
    expect(renameHint({facts: 0, workItems: 1})).toBe(
      'Its 1 work item keeps it, under the new name',
    );
    expect(renameHint({facts: 1, workItems: 0})).toBe(
      'Its 1 fact keeps it, under the new name',
    );
    expect(renameHint({facts: 2, workItems: 0})).toBe(
      'Its 2 facts keep it, under the new name',
    );
    expect(renameHint({facts: 1, workItems: 1})).toBe(
      'Its 1 fact and 1 work item keep it, under the new name',
    );
    expect(renameHint({facts: 2, workItems: 3})).toBe(
      'Its 2 facts and 3 work items keep it, under the new name',
    );
  });

  it('says when nothing has it', () => {
    expect(renameHint({facts: 0, workItems: 0})).toBe('Nothing has it yet');
  });
});

describe('removeNote', () => {
  it('says what the label comes off', () => {
    expect(removeNote({facts: 2, workItems: 3})).toBe(
      'It comes off its 2 facts and 3 work items.',
    );
    expect(removeNote({facts: 0, workItems: 1})).toBe(
      'It comes off its 1 work item.',
    );
  });

  it('is nothing for a label on nothing', () => {
    expect(removeNote({facts: 0, workItems: 0})).toBeNull();
  });
});
