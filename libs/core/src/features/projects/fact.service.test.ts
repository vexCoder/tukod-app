import type {
  Fact,
  ProjectRepository,
  TagRecord,
  TagRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from './project.errors';
import {TagNotFoundError} from './tag.errors';
import {
  BlankFactLabelError,
  FactNotFoundError,
  InvalidFactKeyError,
} from './fact.errors';
import {FactService} from './fact.service';

const tags: TagRecord[] = [
  {id: 't1', projectId: 'p1', name: 'db'},
  {id: 't2', projectId: 'p1', name: 'ui'},
  {id: 'other', projectId: 'p2', name: 'db'},
];

const fact = (key: string, value = 'x', tagIds: string[] = []): Fact => ({
  key,
  label: key,
  value,
  tagIds,
});

/** Mocks that answer the way the real repositories do: `p1` holds `stored`. */
function setup(stored: Fact[] = []) {
  let facts = stored;
  const projectRepository = {
    updateFacts: vi
      .fn<ProjectRepository['updateFacts']>()
      .mockImplementation((id, change) => {
        if (id !== 'p1') return Promise.resolve(false);
        facts = change(facts);
        return Promise.resolve(true);
      }),
  };
  const tagRepository = {
    getTag: vi
      .fn<TagRepository['getTag']>()
      .mockImplementation(id =>
        Promise.resolve(tags.find(tag => tag.id === id) ?? null),
      ),
  };
  const service = new FactService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    tagRepository: tagRepository as unknown as TagRepository,
  });
  return {service, projectRepository, facts: () => facts};
}

describe('setFact', () => {
  it('adds a new fact at the end, label and value trimmed', async () => {
    const {service, facts} = setup([fact('summary')]);

    const saved = await service.setFact('p1', {
      key: 'glance.language',
      label: ' Language ',
      value: ' TypeScript ',
    });

    expect(saved).toEqual({
      key: 'glance.language',
      label: 'Language',
      value: 'TypeScript',
      tagIds: [],
    });
    expect(facts()).toEqual([fact('summary'), saved]);
  });

  it('replaces the fact with the same key, in its place', async () => {
    const {service, facts} = setup([
      fact('summary'),
      fact('command.test', 'npm test'),
      fact('glance.language'),
    ]);

    await service.setFact('p1', {
      key: 'command.test',
      label: 'command.test',
      value: 'pnpm test',
    });

    expect(facts()).toEqual([
      fact('summary'),
      fact('command.test', 'pnpm test'),
      fact('glance.language'),
    ]);
  });

  it("keeps the project's tags it is given, each once", async () => {
    const {service} = setup();

    const saved = await service.setFact('p1', {
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tagIds: ['t1', 't2', 't1'],
    });

    expect(saved.tagIds).toEqual(['t1', 't2']);
  });

  it('refuses a key that is not lower-case words joined by dots', async () => {
    const {service, projectRepository} = setup();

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
    expect(projectRepository.updateFacts).not.toHaveBeenCalled();
  });

  it('takes keys with digits, hyphens and several parts', async () => {
    const {service, facts} = setup();

    for (const key of ['summary', 'command.test-e2e', 'folder.v2.api']) {
      await service.setFact('p1', {key, label: 'x', value: 'x'});
    }

    expect(facts().map(f => f.key)).toEqual([
      'summary',
      'command.test-e2e',
      'folder.v2.api',
    ]);
  });

  it("refuses a blank label, or a tag that isn't the project's", async () => {
    const {service, projectRepository} = setup();

    await expect(
      service.setFact('p1', {key: 'summary', label: ' ', value: 'x'}),
    ).rejects.toStrictEqual(new BlankFactLabelError());
    await expect(
      service.setFact('p1', {
        key: 'summary',
        label: 'Summary',
        value: 'x',
        tagIds: ['other'],
      }),
    ).rejects.toStrictEqual(new TagNotFoundError('other'));
    await expect(
      service.setFact('p1', {
        key: 'summary',
        label: 'Summary',
        value: 'x',
        tagIds: ['nope'],
      }),
    ).rejects.toStrictEqual(new TagNotFoundError('nope'));
    expect(projectRepository.updateFacts).not.toHaveBeenCalled();
  });

  it('refuses a project that does not exist', async () => {
    const {service} = setup();

    await expect(
      service.setFact('nope', {key: 'summary', label: 'Summary', value: 'x'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
  });
});

describe('removeFact', () => {
  it('removes the fact with that key and keeps the rest in order', async () => {
    const {service, facts} = setup([fact('a'), fact('b'), fact('c')]);

    await service.removeFact('p1', 'b');

    expect(facts()).toEqual([fact('a'), fact('c')]);
  });

  it('refuses a key the project has no fact for, or a missing project', async () => {
    const {service, facts} = setup([fact('a')]);

    await expect(service.removeFact('p1', 'b')).rejects.toStrictEqual(
      new FactNotFoundError('b'),
    );
    await expect(service.removeFact('nope', 'a')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    expect(facts()).toEqual([fact('a')]);
  });
});
