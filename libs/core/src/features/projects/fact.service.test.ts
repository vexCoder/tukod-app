import type {
  FactRecord,
  FactRepository,
  NewFact,
  ProjectRecord,
  ProjectRepository,
  LabelRecord,
  LabelRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {
  BlankFactLabelError,
  FactNotFoundError,
  InvalidFactKeyError,
} from './fact.errors';
import {FactService} from './fact.service';
import {ProjectNotFoundError} from './project.errors';
import {LabelNotFoundError} from './label.errors';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const labels: LabelRecord[] = [
  {id: 't1', projectId: 'p1', name: 'db', ...stamped},
  {id: 't2', projectId: 'p1', name: 'ui', ...stamped},
  {id: 'other', projectId: 'p2', name: 'db', ...stamped},
];

const fact = (key: string, value = 'x'): NewFact => ({
  projectId: 'p1',
  key,
  label: key,
  value,
  labelIds: [],
});

/**
 * Mocks that answer the way the real repositories do: `p1` is the only
 * project, and its facts start as `stored`, in that order.
 */
function setup(stored: NewFact[] = []) {
  let facts: FactRecord[] = [];
  let nextId = 1;
  const upsert = (input: NewFact): FactRecord => {
    const existing = facts.find(
      f => f.projectId === input.projectId && f.key === input.key,
    );
    // Like the real one: a replaced fact keeps when it was made.
    const saved: FactRecord = existing
      ? {
          ...existing,
          label: input.label,
          value: input.value,
          labelIds: input.labelIds,
          updatedAt: new Date(1),
        }
      : {
          ...input,
          ...stamped,
          id: `f${nextId++}`,
          position:
            Math.max(
              0,
              ...facts
                .filter(f => f.projectId === input.projectId)
                .map(f => f.position),
            ) + 1,
        };
    facts = existing
      ? facts.map(f => (f.id === saved.id ? saved : f))
      : [...facts, saved];
    return saved;
  };
  stored.forEach(upsert);

  const factRepository = {
    upsertFact: vi
      .fn<FactRepository['upsertFact']>()
      .mockImplementation(input => Promise.resolve(upsert(input))),
    getFactByKey: vi
      .fn<FactRepository['getFactByKey']>()
      .mockImplementation((projectId, key) =>
        Promise.resolve(
          facts.find(f => f.projectId === projectId && f.key === key) ?? null,
        ),
      ),
    listFactsByProject: vi
      .fn<FactRepository['listFactsByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(
          facts
            .filter(f => f.projectId === projectId)
            .sort((a, b) => a.position - b.position),
        ),
      ),
    deleteFact: vi.fn<FactRepository['deleteFact']>().mockImplementation(id => {
      const before = facts.length;
      facts = facts.filter(f => f.id !== id);
      return Promise.resolve(facts.length < before);
    }),
  };
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(id === project.id ? project : null),
      ),
  };
  const labelRepository = {
    getLabel: vi
      .fn<LabelRepository['getLabel']>()
      .mockImplementation(id =>
        Promise.resolve(labels.find(label => label.id === id) ?? null),
      ),
  };
  // FactService only uses these methods, so only those are mocked.
  const service = new FactService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    factRepository,
    labelRepository: labelRepository as unknown as LabelRepository,
  });
  const keys = () => facts.map(f => [f.key, f.value]);
  return {service, factRepository, keys};
}

describe('listFacts', () => {
  it("gives the project's facts in their order", async () => {
    const {service} = setup([fact('summary'), fact('rule.no-xero')]);

    expect(
      (await service.listFacts('p1')).map(f => [f.key, f.position]),
    ).toEqual([
      ['summary', 1],
      ['rule.no-xero', 2],
    ]);
  });
});

describe('setFact', () => {
  it('adds a new fact at the end, label and value trimmed', async () => {
    const {service, factRepository, keys} = setup([fact('summary')]);

    const saved = await service.setFact('p1', {
      key: 'glance.language',
      label: ' Language ',
      value: ' TypeScript ',
    });

    expect(factRepository.upsertFact).toHaveBeenLastCalledWith({
      projectId: 'p1',
      key: 'glance.language',
      label: 'Language',
      value: 'TypeScript',
      labelIds: [],
    });
    expect(saved).toEqual({
      id: 'f2',
      projectId: 'p1',
      key: 'glance.language',
      label: 'Language',
      value: 'TypeScript',
      labelIds: [],
      position: 2,
      ...stamped,
    });
    expect(keys()).toEqual([
      ['summary', 'x'],
      ['glance.language', 'TypeScript'],
    ]);
  });

  it('replaces the fact with the same key, in its place', async () => {
    const {service, keys} = setup([
      fact('summary'),
      fact('command.test', 'npm test'),
      fact('glance.language'),
    ]);

    const saved = await service.setFact('p1', {
      key: 'command.test',
      label: 'Test',
      value: 'pnpm test',
    });

    expect(saved).toMatchObject({id: 'f2', label: 'Test', position: 2});
    expect(keys()).toEqual([
      ['summary', 'x'],
      ['command.test', 'pnpm test'],
      ['glance.language', 'x'],
    ]);
  });

  it('keeps a rule as a fact in the rule section, its value saying why', async () => {
    const {service} = setup();

    const saved = await service.setFact('p1', {
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: "It's production",
      labelIds: ['t1'],
    });

    expect(saved).toEqual({
      id: 'f1',
      projectId: 'p1',
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: "It's production",
      labelIds: ['t1'],
      position: 1,
      ...stamped,
    });
  });

  it("keeps the project's labels it is given, each once, in order", async () => {
    const {service, factRepository} = setup();

    await service.setFact('p1', {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      labelIds: ['t2', 't1', 't2'],
    });

    expect(factRepository.upsertFact).toHaveBeenCalledWith(
      expect.objectContaining({labelIds: ['t2', 't1']}),
    );
  });

  it('refuses a key that is not lower-case words joined by dots', async () => {
    const {service, factRepository} = setup();

    for (const key of [
      '',
      'Glance',
      'glance.',
      '.glance',
      'glance..x',
      'a b',
      'folder.libs/db',
    ]) {
      await expect(
        service.setFact('p1', {key, label: 'x', value: 'x'}),
      ).rejects.toStrictEqual(new InvalidFactKeyError(key));
    }
    expect(factRepository.upsertFact).not.toHaveBeenCalled();
  });

  it('takes keys with digits, hyphens and several parts', async () => {
    const {service, keys} = setup();

    for (const key of ['summary', 'command.test-e2e', 'folder.v2.api']) {
      await service.setFact('p1', {key, label: 'x', value: 'x'});
    }

    expect(keys().map(([key]) => key)).toEqual([
      'summary',
      'command.test-e2e',
      'folder.v2.api',
    ]);
  });

  it("refuses a blank label, or a label that isn't the project's", async () => {
    const {service, factRepository} = setup();

    await expect(
      service.setFact('p1', {key: 'summary', label: ' ', value: 'x'}),
    ).rejects.toStrictEqual(new BlankFactLabelError());
    for (const labelId of ['other', 'nope']) {
      await expect(
        service.setFact('p1', {
          key: 'summary',
          label: 'Summary',
          value: 'x',
          labelIds: ['t1', labelId],
        }),
      ).rejects.toStrictEqual(new LabelNotFoundError(labelId));
    }
    expect(factRepository.upsertFact).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist', async () => {
    const {service, factRepository} = setup();

    await expect(
      service.setFact('nope', {key: 'summary', label: 'Summary', value: 'x'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
    expect(factRepository.upsertFact).not.toHaveBeenCalled();
  });
});

describe('removeFact', () => {
  it('removes the fact with that key and keeps the rest in order', async () => {
    const {service, factRepository, keys} = setup([
      fact('a'),
      fact('b'),
      fact('c'),
    ]);

    await service.removeFact('p1', 'b');

    expect(factRepository.deleteFact).toHaveBeenCalledWith('f2');
    expect(keys()).toEqual([
      ['a', 'x'],
      ['c', 'x'],
    ]);
  });

  it("refuses a key the project has no fact for, even another project's", async () => {
    const {service, factRepository, keys} = setup([fact('a')]);

    await expect(service.removeFact('p1', 'b')).rejects.toStrictEqual(
      new FactNotFoundError('b'),
    );
    await expect(service.removeFact('p2', 'a')).rejects.toStrictEqual(
      new FactNotFoundError('a'),
    );
    expect(factRepository.deleteFact).not.toHaveBeenCalled();
    expect(keys()).toEqual([['a', 'x']]);
  });
});
