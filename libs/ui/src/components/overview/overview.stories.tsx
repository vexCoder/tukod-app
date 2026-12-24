import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  AppWindow,
  Code,
  Database,
  FlaskConical,
  ScrollText,
  Terminal,
} from 'lucide-react';
import {
  FileTree,
  OverviewItem,
  OverviewRow,
  OverviewSection,
  OverviewValue,
} from './Overview';

const meta = {
  title: 'Overview/Sections',
  component: OverviewSection,
  args: {title: 'Stack', children: null},
  decorators: Story => (
    <div className="w-696 bg-app p-16">
      <Story />
    </div>
  ),
} satisfies Meta<typeof OverviewSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Stack: Story = {
  render: () => (
    <OverviewSection title="Stack" count={5} onAdd={() => {}}>
      <OverviewRow icon={Code} label="Language">
        <OverviewValue label="Language" value="TypeScript, strict, ESM" />
      </OverviewRow>
      <OverviewRow icon={AppWindow} label="Framework">
        <OverviewValue
          label="Framework"
          value="React 19"
          labels={['frontend']}
        />
        <OverviewValue
          label="Framework"
          value="Electron"
          labels={['desktop']}
        />
      </OverviewRow>
      <OverviewRow icon={Database} label="Database">
        <OverviewValue label="Database" value="SQLite" onEdit={() => {}} />
      </OverviewRow>
      <OverviewRow icon={FlaskConical} label="Tests">
        <OverviewValue label="Tests" value="Vitest, through `vp test`" />
      </OverviewRow>
    </OverviewSection>
  ),
};

/** A plan's section: its + shows only while it is hovered. */
export const AddOnHover: Story = {
  render: () => (
    <OverviewSection
      title="Questions"
      count="1 open · 2 answered"
      onAdd={() => {}}
      addOnHover
    >
      <OverviewItem icon={ScrollText} label="Where do tokens live?" />
    </OverviewSection>
  ),
};

export const Rules: Story = {
  render: () => (
    <OverviewSection title="Rules" count={2} onAdd={() => {}}>
      <OverviewItem
        icon={ScrollText}
        label="Commit messages are one line"
        value="Format <type>: <summary>, in the present tense, with no body or trailers."
      />
      <OverviewItem
        icon={ScrollText}
        label="Never call Xero"
        labels={['api']}
        value="It is production: there is no sandbox, and a call there moves real money."
        onAsk={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
      />
    </OverviewSection>
  ),
};

export const Commands: Story = {
  render: () => (
    <OverviewSection title="Commands" count={2} onAdd={() => {}}>
      <OverviewItem
        icon={Terminal}
        label="pnpm build"
        value="builds every package"
      />
      <OverviewItem
        icon={Terminal}
        label="pnpm test"
        value="runs the unit and integration tests"
      />
    </OverviewSection>
  ),
};

export const Folders: Story = {
  render: () => (
    <FileTree
      label="Folders"
      defaultExpanded={['apps', 'apps/desktop', 'libs', 'libs/infra-db']}
      nodes={[
        {
          id: 'apps',
          name: 'apps/',
          children: [
            {
              id: 'apps/desktop',
              name: 'desktop/',
              note: 'the Electron app',
              children: [
                {
                  id: 'apps/desktop/src/api/routers',
                  name: 'src/api/routers/',
                  note: 'the routes the UI calls',
                  labels: ['api'],
                },
                {
                  id: 'apps/desktop/tests/e2e',
                  name: 'tests/e2e/',
                  note: 'end-to-end tests, named *.e2e.ts',
                },
              ],
            },
            {
              id: 'apps/web',
              name: 'web/',
              note: 'the screens and their routes',
              labels: ['ui'],
            },
          ],
        },
        {
          id: 'libs',
          name: 'libs/',
          children: [
            {
              id: 'libs/core',
              name: 'core/',
              note: 'boards, tasks and sessions',
            },
            {
              id: 'libs/infra-agent',
              name: 'infra-agent/',
              note: 'agents over ACP',
              labels: ['api'],
            },
            {
              id: 'libs/infra-db',
              name: 'infra-db/',
              note: 'the database',
              labels: ['db'],
              children: [
                {
                  id: 'libs/infra-db/migrations',
                  name: 'migrations/sqlite/',
                  note: 'one migration until the first release',
                },
              ],
            },
          ],
        },
      ]}
    />
  ),
};
