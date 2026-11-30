import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {EditPanel, TitleInput} from '../forms/EditPanel';
import {Segmented} from '../forms/Segmented';
import {TextField} from '../forms/TextField';
import {GoalItem, MilestoneItem, PlanWorkItem} from './PlanItems';
import {AnsweredQuestion, AskQuestion, OpenQuestion} from './Question';

const meta = {
  title: 'Plan/Question',
  component: OpenQuestion,
  args: {
    number: 2,
    text: 'Which scopes do we ask for?',
    options: [
      {
        label: 'openid email profile',
        description: 'Sign-in only: the least we need.',
      },
      {
        label: '…plus calendar.readonly',
        description: 'For the calendar sync planned in TUK-15.',
      },
    ],
    askedBy: 'Claude Code on W3',
    time: '14:04',
    answersTo: 'Claude Code on W3',
    onAnswer: () => {},
  },
  decorators: Story => (
    <div className="w-696 bg-app p-16">
      <Story />
    </div>
  ),
} satisfies Meta<typeof OpenQuestion>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PickOne: Story = {};
export const PickAny: Story = {
  args: {
    number: 4,
    text: 'Which checks run on Review?',
    multiple: true,
    options: [
      {label: 'pnpm test', description: 'Unit and integration tests.'},
      {label: 'pnpm lint'},
      {label: 'pnpm build', description: 'Slow: about two minutes.'},
    ],
    askedBy: 'project chat',
    answersTo: 'Claude Code in the project chat',
  },
};
export const Answered: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <AnsweredQuestion
        number={1}
        text="Where do tokens live?"
        answer="The OS keychain"
        askedBy="Claude Code on W3"
      />
      <AnsweredQuestion
        number={3}
        text="Which OAuth library?"
        answer="openid-client"
        words="It already handles PKCE."
        askedBy="project chat"
      />
    </div>
  ),
};
export const Asking: Story = {
  render: () => <AskQuestion number={4} onAsk={() => {}} onCancel={() => {}} />,
};
export const AskingRefused: Story = {
  render: () => (
    <AskQuestion
      number={4}
      onAsk={() => {}}
      onCancel={() => {}}
      error="There is no task TUK-9."
    />
  ),
};
export const AnswerRefused: Story = {
  args: {error: 'The task has no question Q2.'},
};

export const GoalsAndMilestones: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <GoalItem
        number={1}
        text="People sign in with Google"
        description="Through the Google consent screen"
        onEdit={() => {}}
        onRemove={() => {}}
      />
      <MilestoneItem
        number={1}
        title="Sign-in works"
        description="The OAuth client, its callback and the users table"
        approved={{count: 0, of: 3}}
        onEdit={() => {}}
        onRemove={() => {}}
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          session="working"
          column={{name: 'Review', color: 'indigo'}}
          onApprovedChange={() => {}}
          onEdit={() => {}}
          onRemove={() => {}}
        />
        <PlanWorkItem
          number={2}
          title="Users table"
          session="waiting"
          tests={{passed: 1, total: 2}}
          column={{name: 'In progress', color: 'amber'}}
          onApprovedChange={() => {}}
          onEdit={() => {}}
          onRemove={() => {}}
        />
        <PlanWorkItem
          number={4}
          title="Callback route and state check"
          column={{name: 'Todo', color: 'gray'}}
          approved
          onApprovedChange={() => {}}
          onEdit={() => {}}
          onRemove={() => {}}
        />
      </MilestoneItem>
      <MilestoneItem number={null}>
        <PlanWorkItem
          number={0}
          title="Spike: pick an OAuth library"
          column={{name: 'Done', color: 'green'}}
          done
          approved
        />
      </MilestoneItem>
    </div>
  ),
};

export const TaskHeadEditing: Story = {
  render: function Render() {
    const [title, setTitle] = useState('Google auth');
    const [type, setType] = useState('feat');
    const [goal, setGoal] = useState(
      'People sign in with their Google account, and stay signed in across restarts.',
    );
    const [scope, setScope] = useState('');
    return (
      <EditPanel
        label="Edit the task"
        hint="Its agents read the change on their next turn"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <TitleInput
          label="Title"
          value={title}
          onValueChange={setTitle}
          error={title.trim() === '' ? 'A task needs a title.' : null}
        />
        <Segmented
          label="Type"
          hideLabel
          mono
          options={['feat', 'fix', 'chore', 'docs', 'refactor', 'test'].map(
            t => ({
              value: t,
              label: t,
            }),
          )}
          value={type}
          onValueChange={setType}
        />
        <TextField label="Goal" value={goal} onValueChange={setGoal} />
        <TextField
          label="Scope"
          value={scope}
          onValueChange={setScope}
          multiline
        />
      </EditPanel>
    );
  },
};
