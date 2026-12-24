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
  User,
} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {
  allFactsLabel,
  byLabel,
  editorHint,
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

  it('shows one of two of a kind as what it is', () => {
    expect(factIcon({key: 'glance.database-postgres'})).toBe(Database);
    expect(factIcon({key: 'glance.database-mongo'})).toBe(Database);
    // Its own whole name first: package-manager is a package.
    expect(factIcon({key: 'glance.package-manager'})).toBe(Package);
    expect(factIcon({key: 'glance.hosting-aws'})).toBe(Layers);
  });

  it('is the section’s icon for any other fact', () => {
    expect(factIcon({key: 'rule.no-xero'})).toBe(ScrollText);
    expect(factIcon({key: 'command.build'})).toBe(Terminal);
    expect(factIcon({key: 'folder.web'})).toBe(Folder);
    expect(factIcon({key: 'people.will'})).toBe(User);
    expect(factIcon({key: 'summary'})).toBe(List);
  });
});

describe('overviewItem', () => {
  it('shows any fact by its short label, with what it says in full under it', () => {
    expect(
      overviewItem({
        key: 'rule.no-xero',
        label: 'No Xero calls',
        value: 'Don’t run anything that might call Xero: it is production.',
      }),
    ).toEqual({
      label: 'No Xero calls',
      value: 'Don’t run anything that might call Xero: it is production.',
    });
  });

  it('shows a command by the command, and a folder by its path, as code without backticks', () => {
    expect(
      overviewItem({
        key: 'command.serve',
        label: '`npx nx serve link-hq-be`',
        value: 'Serves HQ on port 3333; start redis first.',
      }),
    ).toEqual({
      label: 'npx nx serve link-hq-be',
      value: 'Serves HQ on port 3333; start redis first.',
      mono: true,
    });
    expect(
      overviewItem({key: 'folder.infra-db', label: 'libs/infra-db', value: ''}),
    ).toEqual({label: 'libs/infra-db', mono: true});
    // Only the code labels lose their backticks.
    expect(
      overviewItem({key: 'glance.tool', label: '`vp` CLI', value: ''}),
    ).toEqual({label: '`vp` CLI'});
  });

  it('shows one with no value by its label alone', () => {
    expect(
      overviewItem({key: 'command.lint', label: 'pnpm lint', value: ' '}),
    ).toEqual({label: 'pnpm lint', mono: true});
  });
});

describe('byLabel', () => {
  const fact = (id: string, label: string) => ({id, label});

  it('puts each label where its first fact is, with all of its facts in their order', () => {
    const rows = byLabel([
      fact('1', 'Framework'),
      fact('2', 'Database'),
      fact('3', ' framework '),
      fact('4', 'Language'),
      fact('5', 'DATABASE'),
    ]);

    expect(rows.map(r => [r.label, r.facts.map(f => f.id)])).toEqual([
      ['Framework', ['1', '3']],
      ['Database', ['2', '5']],
      ['Language', ['4']],
    ]);
  });

  it('gives no rows for no facts', () => {
    expect(byLabel([])).toEqual([]);
  });
});

describe('fieldNamesOf', () => {
  it('names a rule’s fields as a short name, then the rule and why', () => {
    expect(fieldNamesOf('rule')).toEqual({
      label: 'Name',
      value: 'The rule, and why',
    });
  });

  it('names a folder’s and a command’s, each in mono', () => {
    expect(fieldNamesOf('folder')).toEqual({
      label: 'Folder',
      value: 'What it is for',
      labelMono: true,
    });
    expect(fieldNamesOf('command')).toEqual({
      label: 'Command',
      value: 'What it does, and when',
      labelMono: true,
    });
  });

  it('names a person’s as their name and what they do, with words to add one', () => {
    expect(fieldNamesOf('people')).toEqual({
      label: 'Name',
      value: 'What they do',
      add: 'Add person',
    });
  });

  it('names any other’s plainly', () => {
    expect(fieldNamesOf('glance')).toEqual({label: 'Name', value: 'Value'});
  });
});

describe('editorHint', () => {
  it('tells how to write a rule, and when anything else is read', () => {
    expect(editorHint('rule')).toBe(
      'A short name, 2–5 words; the rule and its why go below.',
    );
    expect(editorHint('command')).toBe(
      'Every agent here reads it from its next turn',
    );
  });
});

describe('allFactsLabel', () => {
  it('counts the facts', () => {
    expect(allFactsLabel(23)).toBe('All 23 facts');
    expect(allFactsLabel(1)).toBe('The 1 fact');
  });
});

const entry = (
  key: string,
  path: string,
  note = '',
  labels: string[] = [],
) => ({
  key,
  path,
  note,
  labels,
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
                    labels: ['api'],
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
