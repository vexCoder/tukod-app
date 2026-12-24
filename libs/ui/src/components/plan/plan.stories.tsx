import type {Meta, StoryObj} from '@storybook/react-vite';
import {GoalItem, MilestoneItem, PlanWorkItem} from './PlanItems';
import {LeftOut, ScopeItem, type ScopePlace} from './ScopeItem';
import {
  AnsweredQuestion,
  AskQuestion,
  GivenAnswers,
  OpenQuestion,
  WaitingQuestion,
} from './Question';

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
    time: '14:04',
    hint: 'The answer goes to Claude Code on W3',
    className: 'bg-raised',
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
    hint: 'The answer goes to Claude Code in the chat',
  },
};
export const Answered: Story = {
  render: () => (
    <div className="flex flex-col gap-8">
      <AnsweredQuestion
        number={1}
        text="Where do tokens live?"
        answer="The OS keychain"
        onChange={() => {}}
      />
      <AnsweredQuestion
        number={3}
        text="Which OAuth library?"
        answer="openid-client"
        words="It already handles PKCE."
        onChange={() => {}}
      />
    </div>
  ),
};
/** As in a chat: one of four, over the message box. */
export const OneOfFour: Story = {
  args: {
    className: 'border-t border-line',
    hint: 'Type below to talk about it first',
    onSkip: () => {},
    steps: {
      about: 'For TUK-12 · 1 answered',
      at: 2,
      of: 4,
      onBack: () => {},
      onNext: () => {},
    },
  },
};
export const Changing: Story = {
  args: {answer: {chosen: [0], words: ''}, onKeep: () => {}},
};
export const Waiting: Story = {
  render: () => (
    <WaitingQuestion
      number={2}
      text="Which scopes do we ask for?"
      note="Build is waiting"
      onAnswer={() => {}}
    />
  ),
};
export const Given: Story = {
  render: () => (
    <GivenAnswers
      answers={[
        {question: 'Where do tokens live?', answer: 'The OS keychain'},
        {question: 'Which library?', answer: null},
        {question: 'Ticket number?', answer: 'No ticket number', was: 'J1210'},
      ]}
    />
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
        onEdit={() => {}}
        onRemove={() => {}}
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          status="done"
          onEdit={() => {}}
          onRemove={() => {}}
        />
        <PlanWorkItem
          number={2}
          title="Users table"
          status="active"
          waiting
          tests={{passed: 1, total: 2}}
          onEdit={() => {}}
          onRemove={() => {}}
        />
        <PlanWorkItem
          number={4}
          title="Callback route and state check"
          status="todo"
          onEdit={() => {}}
          onRemove={() => {}}
        />
      </MilestoneItem>
      <MilestoneItem number={null}>
        <PlanWorkItem
          number={0}
          title="Spike: pick an OAuth library"
          status="done"
        />
      </MilestoneItem>
    </div>
  ),
};

const PLACES: ScopePlace[] = [
  {
    number: 1,
    scope: 'hq-be',
    module: 'users/user.entity.ts',
    changes: 'Adds a Google ID',
    impact: 'high',
    notes: 'Every sign-in reads this table',
  },
  {
    number: 2,
    scope: 'hq-be',
    module: 'auth/',
    changes: 'Adds Google sign-in',
    impact: 'medium',
    notes: 'Email sign-in shares this code',
  },
  {
    number: 3,
    scope: 'hq-fe',
    module: 'sign-in/',
    changes: 'Adds the Google button',
    impact: 'low',
    notes: '',
  },
];

export const Scope: Story = {
  render: () => (
    <div>
      {PLACES.map(place => (
        <ScopeItem
          key={place.module}
          place={place}
          render={<a href="#place" />}
          onRemove={() => {}}
        />
      ))}
      <LeftOut>
        <span className="text-body text-muted">
          Other sign-ins, like GitHub or Apple
        </span>
      </LeftOut>
    </div>
  ),
};
