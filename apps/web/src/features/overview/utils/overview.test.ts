import {
  AppWindow,
  Code,
  Database,
  FlaskConical,
  Folder,
  Layers,
  List,
  Package,
  ScrollText,
  Terminal,
} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {
  allFactsLabel,
  factIcon,
  fieldNamesOf,
  folderTree,
  openFolders,
  overviewItem,
} from './overview';

describe('factIcon', () => {
  it('shows what a stack fact is about', () => {
    expect(factIcon({key: 'glance.language'})).toBe(Code);
    expect(factIcon({key: 'glance.packages'})).toBe(Package);
    expect(factIcon({key: 'glance.tests'})).toBe(FlaskConical);
    expect(factIcon({key: 'glance.app'})).toBe(AppWindow);
    expect(factIcon({key: 'glance.database'})).toBe(Database);
    expect(factIcon({key: 'glance.hosting'})).toBe(Layers);
  });

  it('is the section’s icon for any other fact', () => {
    expect(factIcon({key: 'rule.no-xero'})).toBe(ScrollText);
    expect(factIcon({key: 'command.build'})).toBe(Terminal);
    expect(factIcon({key: 'folder.web'})).toBe(Folder);
    expect(factIcon({key: 'deploy.where'})).toBe(List);
  });
});

describe('overviewItem', () => {
  it('shows a rule as its words, with its why under them', () => {
    expect(
      overviewItem({
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It is production.',
      }),
    ).toEqual({label: 'Never call Xero', description: 'It is production.'});
    expect(
      overviewItem({key: 'rule.dev', label: 'Branch from dev', value: ' '}),
    ).toEqual({label: 'Branch from dev'});
  });

  it('shows a command first, in mono, then what it is', () => {
    expect(
      overviewItem({key: 'command.build', label: 'Build', value: 'pnpm build'}),
    ).toEqual({label: 'pnpm build', note: 'Build', mono: true});
  });

  it('shows the stack by its value first, then what it is', () => {
    expect(
      overviewItem({
        key: 'glance.language',
        label: 'Language',
        value: 'TypeScript, strict, ESM',
      }),
    ).toEqual({label: 'TypeScript, strict, ESM', note: 'Language'});
  });

  it('shows anything else, or one with no value, by its label first', () => {
    expect(
      overviewItem({key: 'deploy.where', label: 'Where', value: 'Fly.io'}),
    ).toEqual({label: 'Where', note: 'Fly.io'});
    expect(
      overviewItem({key: 'command.lint', label: 'Lint', value: ''}),
    ).toEqual({label: 'Lint'});
  });
});

describe('fieldNamesOf', () => {
  it('names a rule’s fields as its words and why', () => {
    expect(fieldNamesOf('rule')).toEqual({label: 'Rule', value: 'Why'});
  });

  it('names a folder’s and a command’s, the code in mono', () => {
    expect(fieldNamesOf('folder')).toEqual({
      label: 'Folder',
      value: 'What it is for',
      labelMono: true,
    });
    expect(fieldNamesOf('command')).toEqual({
      label: 'Label',
      value: 'Command',
      valueMono: true,
    });
  });

  it('names any other’s plainly', () => {
    expect(fieldNamesOf('glance')).toEqual({label: 'Label', value: 'Value'});
  });
});

describe('allFactsLabel', () => {
  it('counts the facts', () => {
    expect(allFactsLabel(23)).toBe('All 23 facts');
    expect(allFactsLabel(1)).toBe('The 1 fact');
  });
});

const entry = (key: string, path: string, note = '', tags: string[] = []) => ({
  key,
  path,
  note,
  tags,
});

describe('folderTree', () => {
  it('puts each folder under the nearest other it is inside, named by the rest of its path', () => {
    expect(
      folderTree([
        entry('folder.desktop', 'apps/desktop', 'the Electron app'),
        entry('folder.routers', 'apps/desktop/src/api/routers', 'routes', [
          'api',
        ]),
        entry('folder.e2e', 'apps/desktop/tests/e2e'),
        entry('folder.src', 'apps/desktop/src'),
      ]),
    ).toEqual([
      {
        id: 'apps/',
        name: 'apps/',
        children: [
          {
            id: 'folder.desktop',
            name: 'desktop/',
            note: 'the Electron app',
            children: [
              {id: 'folder.e2e', name: 'tests/e2e/'},
              {
                id: 'folder.src',
                name: 'src/',
                children: [
                  {
                    id: 'folder.routers',
                    name: 'api/routers/',
                    note: 'routes',
                    tags: ['api'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it('keeps a folder at the top when it is one, and names files without a slash, as files', () => {
    expect(
      folderTree([
        entry('folder.design', 'design', 'the FigCraft files'),
        entry('folder.claude', 'CLAUDE.md', 'the rules'),
        entry('folder.schema', 'design/src/schema.ts'),
      ]),
    ).toEqual([
      {
        id: 'folder.design',
        name: 'design/',
        note: 'the FigCraft files',
        children: [{id: 'folder.schema', name: 'src/schema.ts', file: true}],
      },
      {id: 'folder.claude', name: 'CLAUDE.md', note: 'the rules', file: true},
    ]);
  });

  it('puts one under its parent whichever comes first, sharing the folder made for their top', () => {
    expect(
      folderTree([
        entry('folder.sqlite', 'libs\\infra-db\\migrations\\sqlite'),
        entry('folder.core', 'libs/core/'),
        entry('folder.db', 'libs/infra-db'),
      ]),
    ).toEqual([
      {
        id: 'libs/',
        name: 'libs/',
        children: [
          {id: 'folder.core', name: 'core/'},
          {
            id: 'folder.db',
            name: 'infra-db/',
            children: [{id: 'folder.sqlite', name: 'migrations/sqlite/'}],
          },
        ],
      },
    ]);
  });

  it('takes the repo’s root off a whole path, and leaves out empty ones', () => {
    expect(
      folderTree(
        [
          entry('folder.web', 'W:\\work\\linkhq\\web', 'the screens'),
          entry('folder.blank', ' '),
          entry('folder.notes', 'C:\\notes'),
        ],
        'W:\\work\\linkhq',
      ),
    ).toEqual([
      {id: 'folder.web', name: 'web/', note: 'the screens'},
      {
        id: 'C:/',
        name: 'C:/',
        children: [{id: 'folder.notes', name: 'notes/'}],
      },
    ]);
  });

  it('is a folder, not a file, when its path ends with a slash', () => {
    expect(folderTree([entry('folder.v2', 'api.v2/')])).toEqual([
      {id: 'folder.v2', name: 'api.v2/'},
    ]);
    expect(folderTree([entry('folder.v2', 'api.v2')])).toEqual([
      {id: 'folder.v2', name: 'api.v2', file: true},
    ]);
  });
});

describe('openFolders', () => {
  it('is every node with nodes under it', () => {
    expect(
      openFolders([
        {
          id: 'apps/',
          name: 'apps/',
          children: [
            {
              id: 'a',
              name: 'desktop/',
              children: [{id: 'b', name: 'src/'}],
            },
            {id: 'c', name: 'web/'},
          ],
        },
        {id: 'd', name: 'design/'},
      ]),
    ).toEqual(['apps/', 'a']);
  });
});
