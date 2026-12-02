import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {ChangesHead} from './ChangesHead';
import {ChangesFiles, ChangesLayout} from './ChangesLayout';
import {ChangesList, type ChangesListPick} from './ChangesList';
import {DiffFile} from './DiffFile';
import type {DiffFileData, DiffNoteData} from './types';

const CLIENT: DiffFileData = {
  path: 'src/google-client.ts',
  status: 'modified',
  added: 2,
  removed: 1,
  hunks: [
    {
      header: '@@ -84,3 +84,4 @@ export class GoogleClient',
      lines: [
        {
          kind: 'context',
          text: '  async refresh(token: Token) {',
          oldNumber: 84,
          newNumber: 84,
        },
        {
          kind: 'remove',
          text: "      grant_type: 'refresh',",
          oldNumber: 85,
          newNumber: null,
        },
        {
          kind: 'add',
          text: "      grant_type: 'refresh_token',",
          oldNumber: null,
          newNumber: 85,
        },
        {
          kind: 'add',
          text: '      refresh_token: token.refresh,',
          oldNumber: null,
          newNumber: 86,
        },
        {kind: 'context', text: '    });', oldNumber: 86, newNumber: 87},
      ],
    },
  ],
};

const LOCK: DiffFileData = {
  path: 'pnpm-lock.yaml',
  status: 'modified',
  added: 1300,
  removed: 312,
  hunks: [{header: '@@ -1 +1 @@', lines: []}],
};

const LOGO: DiffFileData = {
  path: 'public/logo.png',
  status: 'modified',
  added: 0,
  removed: 0,
  binary: {oldSize: 18_637, newSize: 22_221},
  hunks: [],
};

/** A file as the page shows it, folding and taking notes as the person does. */
function File({file, folded}: {file: DiffFileData; folded?: boolean}) {
  const [open, setOpen] = useState(true);
  const [unfolded, setUnfolded] = useState(false);
  const [notes, setNotes] = useState<DiffNoteData[]>([]);
  return (
    <DiffFile
      file={file}
      open={open}
      onOpenChange={setOpen}
      folded={
        folded && !unfolded
          ? {lines: file.added + file.removed, generated: true}
          : null
      }
      onUnfold={() => setUnfolded(true)}
      notes={notes}
      onAddNote={(at, text) =>
        setNotes(was => [
          ...was,
          {id: String(was.length), side: at.side, line: at.line, text},
        ])
      }
      onEditNote={(id, text) =>
        setNotes(was => was.map(n => (n.id === id ? {...n, text} : n)))
      }
      onRemoveNote={id => setNotes(was => was.filter(n => n.id !== id))}
    />
  );
}

const meta = {
  title: 'Diff/Changes',
  component: DiffFile,
  args: {file: CLIENT, open: true, onOpenChange: () => {}},
  decorators: Story => (
    <div className="h-640 w-1152 bg-app">
      <Story />
    </div>
  ),
} satisfies Meta<typeof DiffFile>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A file block, folded and binary ones beside it. Hover a line for its +. */
export const Files: Story = {
  render: () => (
    <ChangesFiles>
      <File file={CLIENT} />
      <File file={LOCK} folded />
      <File file={LOGO} />
    </ChangesFiles>
  ),
};

/** The whole page: the list, a work item picked, live. ↑ and ↓ move. */
export const Page: Story = {
  render: function Render() {
    const [picked, setPicked] = useState<ChangesListPick>(3);
    return (
      <ChangesLayout
        label="W3 Callback route"
        view={String(picked)}
        list={
          <ChangesList
            whole={{added: 1315, removed: 422}}
            items={[
              {
                number: 1,
                title: 'Google OAuth client',
                working: false,
                column: {name: 'Done', color: 'green'},
                added: 1247,
                removed: 418,
                empty: false,
              },
              {
                number: 3,
                title: 'Callback route',
                working: true,
                column: {name: 'In progress', color: 'amber'},
                added: 62,
                removed: 4,
                empty: false,
              },
              {
                number: 5,
                title: 'Add sign-out to the menu',
                working: false,
                column: {name: 'To do', color: 'gray'},
                added: 0,
                removed: 0,
                empty: true,
              },
            ]}
            loose={2}
            picked={picked}
            onPick={setPicked}
          />
        }
      >
        <ChangesHead
          kind="item"
          number={3}
          title="Callback route"
          column={{name: 'In progress', color: 'amber'}}
          files={1}
          added={2}
          removed={1}
          live
          line="Build is working on W3. These are its changes so far."
          notes={1}
          onSend={() => {}}
        />
        <ChangesFiles>
          <File file={CLIENT} />
        </ChangesFiles>
      </ChangesLayout>
    );
  },
};
