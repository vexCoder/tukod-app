import type {
  ProjectRecord,
  ProjectRepository,
  TagRecord,
  TagRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from './project.errors';
import {
  BlankTagNameError,
  TagNameTakenError,
  TagNotFoundError,
} from './tag.errors';
import {TagService} from './tag.service';

const project: ProjectRecord = {
  id: 'p1',
  name: 'linkhq',
  key: 'LIN',
  path: '/work/linkhq',
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  envLogins: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const dbTag: TagRecord = {id: 't1', projectId: 'p1', name: 'db', ...stamped};

/** Mocks that answer the way the real repositories do. */
function setup() {
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(id === project.id ? project : null),
      ),
  };
  const tagRepository = {
    createTag: vi
      .fn<TagRepository['createTag']>()
      .mockImplementation(tag =>
        Promise.resolve({id: 't9', ...tag, ...stamped}),
      ),
    getTag: vi
      .fn<TagRepository['getTag']>()
      .mockImplementation(id =>
        Promise.resolve(id === dbTag.id ? dbTag : null),
      ),
    getTagByName: vi
      .fn<TagRepository['getTagByName']>()
      .mockImplementation((projectId, name) =>
        Promise.resolve(
          projectId === dbTag.projectId && name === dbTag.name ? dbTag : null,
        ),
      ),
    listTagsByProject: vi
      .fn<TagRepository['listTagsByProject']>()
      .mockResolvedValue([dbTag]),
    updateTag: vi.fn<TagRepository['updateTag']>().mockResolvedValue(true),
    deleteTag: vi.fn<TagRepository['deleteTag']>().mockResolvedValue(true),
  };
  const service = new TagService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    tagRepository,
  });
  return {tagRepository, service};
}

describe('addTag', () => {
  it('saves the name, trimmed, on its project', async () => {
    const {tagRepository, service} = setup();

    expect(await service.addTag('p1', '  ui ')).toEqual({
      id: 't9',
      projectId: 'p1',
      name: 'ui',
      ...stamped,
    });
    expect(tagRepository.createTag).toHaveBeenCalledWith({
      projectId: 'p1',
      name: 'ui',
    });
  });

  it('refuses a blank name, a missing project or a taken name', async () => {
    const {tagRepository, service} = setup();

    await expect(service.addTag('p1', ' ')).rejects.toStrictEqual(
      new BlankTagNameError(),
    );
    await expect(service.addTag('nope', 'ui')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    await expect(service.addTag('p1', ' db')).rejects.toStrictEqual(
      new TagNameTakenError('db'),
    );
    expect(tagRepository.createTag).not.toHaveBeenCalled();
  });
});

describe('renameTag', () => {
  it('saves the new name, trimmed', async () => {
    const {tagRepository, service} = setup();

    await service.renameTag('t1', ' database ');

    expect(tagRepository.updateTag).toHaveBeenCalledWith('t1', {
      name: 'database',
    });
  });

  it('lets a tag keep its own name', async () => {
    const {tagRepository, service} = setup();

    await service.renameTag('t1', 'db');

    expect(tagRepository.updateTag).toHaveBeenCalledWith('t1', {
      name: 'db',
    });
  });

  it("refuses a blank name, a missing tag, or another tag's name", async () => {
    const {tagRepository, service} = setup();
    tagRepository.getTag.mockImplementation(id =>
      Promise.resolve(
        id === 't2'
          ? {id: 't2', projectId: 'p1', name: 'ui', ...stamped}
          : null,
      ),
    );

    await expect(service.renameTag('t2', '')).rejects.toStrictEqual(
      new BlankTagNameError(),
    );
    await expect(service.renameTag('nope', 'x')).rejects.toStrictEqual(
      new TagNotFoundError('nope'),
    );
    await expect(service.renameTag('t2', 'db')).rejects.toStrictEqual(
      new TagNameTakenError('db'),
    );
    expect(tagRepository.updateTag).not.toHaveBeenCalled();
  });
});

describe('removeTag', () => {
  it('deletes the tag, and refuses one that does not exist', async () => {
    const {tagRepository, service} = setup();

    await service.removeTag('t1');
    expect(tagRepository.deleteTag).toHaveBeenCalledWith('t1');

    tagRepository.deleteTag.mockResolvedValue(false);
    await expect(service.removeTag('nope')).rejects.toStrictEqual(
      new TagNotFoundError('nope'),
    );
  });
});
