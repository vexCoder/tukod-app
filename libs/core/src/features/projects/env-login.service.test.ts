import {join} from 'node:path';
import type {
  EnvLoginPick,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {EnvLoginService, type EnvLoginServiceDeps} from './env-login.service';

/** The disk: each file's text, by its full path. */
const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs/promises', () => ({
  mkdir: () => Promise.resolve(),
  readFile: (path: string) => Promise.resolve(disk.get(path)!),
  writeFile: (path: string, text: string) => {
    disk.set(path, text);
    return Promise.resolve();
  },
}));
beforeEach(() => disk.clear());

const repo = join('/work', 'tukod');
const live = 'postgres://ann:pw@db.example.com/app';

/** p1 is the only project, with these .env files and what was picked before. */
function setup(files: Record<string, string>, envLogins: EnvLoginPick[] = []) {
  const at = new Date('2026-12-01T10:00:00Z');
  const project: ProjectRecord = {
    id: 'p1',
    name: 'tukod',
    key: 'TUK',
    path: repo,
    folders: [],
    baseBranch: 'dev',
    workflowId: null,
    envLogins,
    createdAt: at,
    updatedAt: at,
  };
  for (const [file, text] of Object.entries(files)) {
    disk.set(join(repo, file), text);
  }
  const updateProject = vi
    .fn<ProjectRepository['updateProject']>()
    .mockImplementation((_, changes) => {
      Object.assign(project, changes);
      return Promise.resolve(true);
    });
  const service = new EnvLoginService({
    projectRepository: {
      getProject: (id: string) =>
        Promise.resolve(id === 'p1' ? {...project} : null),
      updateProject,
    } as unknown as EnvLoginServiceDeps['projectRepository'],
    git: {
      ignoredEnvFiles: () => Promise.resolve(Object.keys(files)),
    },
  });
  return {service, project, updateProject};
}

describe('listLogins', () => {
  it('has each name with its files and what was picked, never what it is set to', async () => {
    const {service} = setup(
      {
        '.env': `PORT=3000\nDATABASE_URL=${live}\nMONGO_URI=mongodb://m.example.com`,
        'api/.env': `DATABASE_URL=${live}`,
      },
      [{name: 'MONGO_URI', choice: 'allow', local: null}],
    );

    expect(await service.listLogins('p1')).toEqual([
      {
        name: 'DATABASE_URL',
        files: ['.env', 'api/.env'],
        choice: null,
        local: null,
      },
      {name: 'MONGO_URI', files: ['.env'], choice: 'allow', local: null},
    ]);
  });

  it('fails for a project that isn’t there', async () => {
    const {service} = setup({});

    await expect(service.listLogins('p9')).rejects.toThrow(
      'There is no project "p9".',
    );
  });
});

describe('pickLogins', () => {
  it('keeps each pick, and those of the names not given', async () => {
    const {service, project} = setup({}, [
      {name: 'A_URL', choice: 'allow', local: null},
      {name: 'B_URL', choice: 'allow', local: null},
    ]);

    await service.pickLogins('p1', [
      {name: 'B_URL', choice: 'leave_out', local: 'forgotten'},
      {name: 'C_URL', choice: 'local', local: ' redis://localhost '},
    ]);

    expect(project.envLogins).toEqual([
      {name: 'A_URL', choice: 'allow', local: null},
      {name: 'B_URL', choice: 'leave_out', local: null},
      {name: 'C_URL', choice: 'local', local: 'redis://localhost'},
    ]);
  });

  it.each([null, '  ', live, 'redis://localhost\nX=1'])(
    'refuses %j as one on this computer, keeping none',
    async local => {
      const {service, updateProject} = setup({});

      await expect(
        service.pickLogins('p1', [
          {name: 'A_URL', choice: 'allow', local: null},
          {name: 'DATABASE_URL', choice: 'local', local},
        ]),
      ).rejects.toThrow('Say what DATABASE_URL is on this computer');
      expect(updateProject).not.toHaveBeenCalled();
    },
  );
});

describe('copyFiles', () => {
  it('writes each file where it is in the project, without what wasn’t picked to stay', async () => {
    const {service, project} = setup(
      {
        '.env': `PORT=3000\nDATABASE_URL=${live}`,
        'api/.env.local': `DATABASE_URL=${live}\nMONGO_URI=mongodb://m.example.com`,
      },
      [{name: 'MONGO_URI', choice: 'allow', local: null}],
    );

    await service.copyFiles(project, join('/tasks', 'TUK-1'));

    const out =
      '# DATABASE_URL is left out by tukod: it connects to another computer';
    expect(disk.get(join('/tasks', 'TUK-1', '.env'))).toBe(`PORT=3000\n${out}`);
    expect(disk.get(join('/tasks', 'TUK-1', 'api', '.env.local'))).toBe(
      `${out}\nMONGO_URI=mongodb://m.example.com`,
    );
  });
});

describe('heldBack', () => {
  it('is the files that have what tasks go without', async () => {
    const {service} = setup(
      {
        '.env': `DATABASE_URL=${live}`,
        '.env.local': 'PORT=3000',
        'api/.env': 'MONGO_URI=mongodb://m.example.com',
      },
      [{name: 'MONGO_URI', choice: 'allow', local: null}],
    );

    expect(await service.heldBack('p1')).toEqual([join(repo, '.env')]);
  });
});
