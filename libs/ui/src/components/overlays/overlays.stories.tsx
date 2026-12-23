import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleX, ListChecks, Plus} from 'lucide-react';
import {useState} from 'react';
import {Button} from '../actions/Button';
import {TextAction} from '../actions/TextAction';
import {Segmented} from '../forms/Segmented';
import {Select} from '../forms/Select';
import {TextField} from '../forms/TextField';
import {
  ArchivedBanner,
  CancelledBanner,
  CleaningBanner,
} from './CancelledBanner';
import {ConfirmDialog} from './ConfirmDialog';
import {Dialog} from './Dialog';
import {EmptyState} from './EmptyState';

const meta = {
  title: 'Overlays/Dialog',
  component: Dialog,
  args: {
    open: true,
    onOpenChange: () => {},
    title: 'New task',
    confirmLabel: 'Add task',
    onConfirm: () => {},
    children: null,
  },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NewTask: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    const [title, setTitle] = useState('Sign out from every device');
    const [type, setType] = useState('feat');
    const [goal, setGoal] = useState('');
    const [workflow, setWorkflow] = useState('w1');
    return (
      <>
        <Button kind="primary" onClick={() => setOpen(true)}>
          New task
        </Button>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title="New task"
          note="It becomes TUK-13, in its own worktree."
          confirmLabel="Add task"
          confirmDisabled={title.trim() === ''}
          onConfirm={() => setOpen(false)}
        >
          <TextField label="Title" value={title} onValueChange={setTitle} />
          <Segmented
            label="Type"
            mono
            options={['feat', 'fix', 'chore', 'docs', 'refactor', 'test'].map(
              t => ({value: t, label: t}),
            )}
            value={type}
            onValueChange={setType}
          />
          <TextField
            label="Goal"
            value={goal}
            onValueChange={setGoal}
            hint="Optional: what is true once it’s done."
          />
          <Select
            label="Workflow"
            hint="Its board is copied from this workflow."
            options={[
              {value: 'w1', label: 'Default'},
              {value: 'w2', label: 'Bug fix'},
            ]}
            value={workflow}
            onValueChange={setWorkflow}
          />
        </Dialog>
      </>
    );
  },
};

export const RemoveTask: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button kind="danger" onClick={() => setOpen(true)}>
          Remove task
        </Button>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title="Remove TUK-9?"
          aside={
            <TextAction kind="link" icon={CircleX}>
              Cancel it instead
            </TextAction>
          }
          cancelLabel="Keep it"
          confirmLabel="Remove task"
          onConfirm={() => setOpen(false)}
        >
          Its worktree goes, with every change in it, and so do its board,
          questions, milestones, goals and work items. Its branches stay.
        </ConfirmDialog>
      </>
    );
  },
};

export const EmptyPage: Story = {
  render: () => (
    <EmptyState
      icon={ListChecks}
      title="No tasks yet"
      action={
        <Button kind="primary" icon={Plus} className="h-32 px-14">
          New task
        </Button>
      }
      ask="Plan a task for signing in with Google."
    >
      A task is planned with Claude Code, then worked across its own board.
    </EmptyState>
  ),
};

export const EmptyColumn: Story = {
  render: () => (
    <div className="w-246">
      <EmptyState
        size="column"
        icon={ListChecks}
        title="No work items yet"
        action={
          <TextAction kind="go" className="font-normal text-muted">
            Open the plan
          </TextAction>
        }
      >
        The plan’s work items land here once you add them.
      </EmptyState>
    </div>
  ),
};

export const Cancelled: Story = {
  render: () => (
    <div className="w-720">
      <CancelledBanner ago="3 days" onRestore={() => {}} onDelete={() => {}} />
      <ArchivedBanner ago="3 days" onDelete={() => {}} />
      <CleaningBanner doing="Archiving" />
    </div>
  ),
};
