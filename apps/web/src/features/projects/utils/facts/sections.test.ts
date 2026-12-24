import {
  Folder,
  Info,
  Layers,
  List,
  Rocket,
  ScrollText,
  Terminal,
  User,
} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import type {Fact} from '@/lib/api';
import {
  groupFacts,
  listedGroups,
  newFactKey,
  refusedField,
  sectionNamed,
  sectionOf,
  slugOf,
} from './sections';

const fact = (key: string): Fact => ({
  id: key,
  projectId: 'p1',
  key,
  label: key,
  value: '',
  labelIds: [],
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

describe('sectionNamed', () => {
  it('names the sections tukod knows, each with its icon', () => {
    expect(sectionNamed('project')).toEqual({
      id: 'project',
      title: 'About',
      icon: Info,
    });
    expect(sectionNamed('glance')).toEqual({
      id: 'glance',
      title: 'Stack',
      icon: Layers,
    });
    expect(sectionNamed('rule')).toEqual({
      id: 'rule',
      title: 'Rules',
      icon: ScrollText,
    });
    expect(sectionNamed('folder')).toEqual({
      id: 'folder',
      title: 'Folders',
      icon: Folder,
    });
    expect(sectionNamed('command')).toEqual({
      id: 'command',
      title: 'Commands',
      icon: Terminal,
    });
    expect(sectionNamed('people')).toEqual({
      id: 'people',
      title: 'People',
      icon: User,
    });
  });

  it('gives Deploy a rocket, though it is a section the chat made up', () => {
    expect(sectionNamed('deploy')).toEqual({
      id: 'deploy',
      title: 'Deploy',
      icon: Rocket,
    });
  });

  it('names any other section by its id in words, with a plain icon', () => {
    expect(sectionNamed('deploy-notes')).toEqual({
      id: 'deploy-notes',
      title: 'Deploy notes',
      icon: List,
    });
  });
});

describe('groupFacts', () => {
  it('puts the known sections first, in their order, then the others as they first appear', () => {
    const facts = [
      fact('summary'),
      fact('command.test'),
      fact('rule.no-xero'),
      fact('deploy.where'),
      fact('people.will'),
      fact('glance.language'),
      fact('command.build'),
      fact('project.about'),
    ];

    expect(
      groupFacts(facts).map(({section, facts: inIt}) => [
        section.id,
        inIt.map(f => f.key),
      ]),
    ).toEqual([
      ['project', ['project.about']],
      ['glance', ['glance.language']],
      ['rule', ['rule.no-xero']],
      ['command', ['command.test', 'command.build']],
      ['people', ['people.will']],
      ['summary', ['summary']],
      ['deploy', ['deploy.where']],
    ]);
  });

  it('gives no groups for no facts', () => {
    expect(groupFacts([])).toEqual([]);
  });
});

describe('listedGroups', () => {
  it('lists the stack, the rules, the commands and the people, empty or not, each with its add row', () => {
    const facts = [
      fact('deploy.where'),
      fact('rule.no-xero'),
      fact('project.about'),
    ];

    expect(
      listedGroups(facts).map(({section, facts: inIt, add}) => [
        section.id,
        inIt.map(f => f.key),
        add,
      ]),
    ).toEqual([
      ['project', ['project.about'], undefined],
      ['glance', [], 'Add to the stack'],
      ['rule', ['rule.no-xero'], 'Add rule'],
      ['command', [], 'Add command'],
      ['people', [], 'Add person'],
      ['deploy', ['deploy.where'], undefined],
    ]);
  });

  it('gives the folders no add row: they are added on Folders', () => {
    const groups = listedGroups([fact('folder.apps'), fact('glance.language')]);

    expect(groups.map(({section, add}) => [section.id, add])).toEqual([
      ['glance', 'Add to the stack'],
      ['rule', 'Add rule'],
      ['folder', undefined],
      ['command', 'Add command'],
      ['people', 'Add person'],
    ]);
    expect(groups[1]!.section.title).toBe('Rules');
  });
});

describe('slugOf', () => {
  it('is the words in lower case, joined by hyphens, with nothing else', () => {
    expect(slugOf('Never call Xero')).toBe('never-call-xero');
    expect(slugOf('  apps/desktop/src  ')).toBe('apps-desktop-src');
    expect(slugOf('Café — déjà vu!')).toBe('cafe-deja-vu');
    expect(slugOf('?!')).toBe('');
  });

  it('keeps to 48 characters, ending on no hyphen', () => {
    expect(slugOf(`${'a'.repeat(47)} b`)).toBe('a'.repeat(47));
  });
});

describe('newFactKey', () => {
  it('is the section and the label as words', () => {
    expect(newFactKey('rule', 'Never call Xero', [])).toBe(
      'rule.never-call-xero',
    );
  });

  it('takes the next number when another fact has the key', () => {
    expect(
      newFactKey('rule', 'Never call Xero', [
        'rule.never-call-xero',
        'rule.never-call-xero-2',
      ]),
    ).toBe('rule.never-call-xero-3');
  });

  it('is `fact` in the section for a label with no words', () => {
    expect(newFactKey('command', '!!', [])).toBe('command.fact');
  });
});

describe('refusedField', () => {
  it('says a refused key is the key’s, and a refused label the label’s', () => {
    expect(
      refusedField(
        '"Bad Key" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.',
      ),
    ).toBe('key');
    expect(refusedField('A fact needs a name.')).toBe('label');
  });

  it('is no field for any other refusal', () => {
    expect(refusedField('There is no label "label-9".')).toBeNull();
  });
});
