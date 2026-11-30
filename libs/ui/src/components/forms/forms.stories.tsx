import type {Meta, StoryObj} from '@storybook/react-vite';
import {FolderGit2, FolderOpen, FolderPlus} from 'lucide-react';
import {useState} from 'react';
import {TextAction} from '../actions/TextAction';
import {ColumnMark} from '../marks/ColumnMark';
import {Checkbox, RadioOptions} from './Choice';
import {Segmented} from './Segmented';
import {Select} from './Select';
import {LockedField, TextField} from './TextField';

const meta = {
  title: 'Forms/Fields',
  component: TextField,
  args: {label: 'Title', value: '', onValueChange: () => {}},
  decorators: Story => (
    <div className="w-340">
      <Story />
    </div>
  ),
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Keeps what is typed. */
function Typed(props: Parameters<typeof TextField>[0]) {
  const [value, setValue] = useState(props.value);
  return <TextField {...props} value={value} onValueChange={setValue} />;
}

export const Placeholder: Story = {
  args: {label: 'Scope', placeholder: 'What’s in it, and what isn’t'},
  render: args => <Typed {...args} />,
};
export const Filled: Story = {
  args: {value: 'Sign out from every device'},
  render: args => <Typed {...args} />,
};
export const WithAHint: Story = {
  args: {
    label: 'Goal',
    value: 'People can end every session',
    hint: 'Optional: what is true once it’s done.',
  },
  render: args => <Typed {...args} />,
};
export const Refused: Story = {
  args: {
    label: 'Folder',
    value: 'W:\\Projects\\notes',
    mono: true,
    error: 'Not in a git repo',
  },
  render: args => <Typed {...args} />,
};
export const WithAnAction: Story = {
  args: {
    label: 'Folder',
    value: 'W:\\Projects\\ts\\linkhq',
    mono: true,
    action: (
      <TextAction kind="link" icon={FolderOpen}>
        Choose…
      </TextAction>
    ),
  },
  render: args => <Typed {...args} />,
};
export const WithoutACaption: Story = {
  args: {
    label: 'What to fix',
    hideLabel: true,
    placeholder: 'What to fix',
    multiline: true,
  },
  render: args => <Typed {...args} />,
};
export const Locked: Story = {
  render: () => (
    <LockedField
      label="Key"
      value="TUK"
      mono
      hint="Its tasks are named by it"
    />
  ),
};

export const Switch: Story = {
  render: function Render() {
    const [kind, setKind] = useState<'repo' | 'new'>('repo');
    const [type, setType] = useState('feat');
    return (
      <div className="flex flex-col gap-20">
        <Segmented
          label="Kind"
          hideLabel
          options={[
            {value: 'repo', label: 'Existing repo', icon: FolderGit2},
            {value: 'new', label: 'New project', icon: FolderPlus},
          ]}
          value={kind}
          onValueChange={setKind}
        />
        <Segmented
          label="Type"
          mono
          options={['feat', 'fix', 'chore', 'docs', 'refactor', 'test'].map(
            t => ({value: t, label: t}),
          )}
          value={type}
          onValueChange={setType}
        />
      </div>
    );
  },
};

const marks = (
  <span className="flex gap-4">
    <ColumnMark color="gray" />
    <ColumnMark color="amber" />
    <ColumnMark color="indigo" />
    <ColumnMark color="green" />
  </span>
);

export const PickOne: Story = {
  name: 'Select',
  render: function Render() {
    const [workflow, setWorkflow] = useState('w1');
    return (
      <Select
        label="Workflow"
        hint="Its board is copied from this workflow."
        options={[
          {value: 'w1', label: 'Default', before: marks},
          {value: 'w2', label: 'Bug fix'},
        ]}
        value={workflow}
        onValueChange={setWorkflow}
      />
    );
  },
};

export const Quiet: Story = {
  name: 'Select, quiet',
  render: function Render() {
    const [shown, setShown] = useState('all');
    return (
      <div className="flex items-end gap-8">
        <h2 className="text-body font-semibold text-fg-soft">Comments</h2>
        <span className="flex-1" />
        <Select
          quiet
          label="Sessions"
          options={[
            {value: 'all', label: 'All sessions'},
            {value: 's1', label: 'In progress · W3'},
            {value: 's2', label: 'Review · W3'},
          ]}
          value={shown}
          onValueChange={setShown}
        />
      </div>
    );
  },
};

export const Options: Story = {
  render: function Render() {
    const [one, setOne] = useState<string | null>('1');
    const [any, setAny] = useState(true);
    return (
      <div className="flex flex-col gap-20">
        <RadioOptions
          label="Which provider?"
          options={[
            {value: '1', label: 'Google'},
            {value: '2', label: 'GitHub'},
          ]}
          value={one}
          onValueChange={setOne}
        />
        <Checkbox checked={any} onCheckedChange={setAny}>
          Sign out on every device
        </Checkbox>
      </div>
    );
  },
};
