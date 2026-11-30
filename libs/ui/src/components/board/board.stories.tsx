import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleX, Terminal, TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {EventLine} from '../lists/EventLine';
import {Board, type BoardColumnInfo} from './Board';
import type {BoardColumns} from './board.primitive';
import {KanbanCard} from './KanbanCard';
import {AddCard, NewCard} from './NewCard';

const meta = {
  title: 'Board/Kanban card',
  component: KanbanCard,
  args: {number: 6, title: 'Store refresh tokens'},
  decorators: Story => (
    <div className="w-262 bg-app p-8">
      <Story />
    </div>
  ),
} satisfies Meta<typeof KanbanCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  args: {
    description: 'In the OS keychain, read back when the app starts',
    tests: {passed: 0, total: 2},
    tags: ['db'],
  },
};

export const Working: Story = {
  args: {
    number: 3,
    title: 'Google OAuth client',
    state: 'working',
    description:
      'Consent URL, token swap and refresh; tokens never reach the logs',
    tests: {passed: 2, total: 4},
    diff: {added: 48, removed: 1},
    event: (
      <EventLine tone="working" icon={Terminal}>
        Ran pnpm test · fixing the refresh body so it sends refresh_token…
      </EventLine>
    ),
    tags: ['api', 'auth', 'oauth', 'tokens', 'refresh', 'google'],
  },
};

export const Failed: Story = {
  args: {
    number: 1,
    title: 'Auth settings screen',
    state: 'failed',
    description: 'Pick the provider and see who is signed in',
    tests: {passed: 3, total: 3},
    diff: {added: 61, removed: 9},
    event: (
      <EventLine tone="failed" icon={CircleX}>
        Check failed · pnpm lint, exit 1
      </EventLine>
    ),
    tags: ['ui'],
  },
};

export const NeedsYou: Story = {
  args: {
    number: 2,
    title: 'Users table',
    description: 'The users table and its repository',
    tests: {passed: 1, total: 2},
    diff: {added: 22, removed: 0},
    event: (
      <EventLine tone="needs-you" icon={TriangleAlert} code="pnpm db:migrate">
        Asks to run
      </EventLine>
    ),
    tags: ['db'],
  },
};

export const New: Story = {
  render: () => (
    <NewCard
      number={7}
      milestones={[{id: '2', mark: 'M2', label: 'Sessions survive a restart'}]}
      goals={[
        {id: '1', mark: 'G1', label: 'People sign in with Google'},
        {id: '2', mark: 'G2', label: 'Tokens survive a restart'},
      ]}
      tags={[
        {id: 't1', label: 'auth'},
        {id: 't2', label: 'db'},
      ]}
      onAdd={() => {}}
      onCancel={() => {}}
    />
  ),
};

const COLUMNS: BoardColumnInfo[] = [
  {id: 'todo', name: 'Todo', color: 'gray', worker: {kind: 'you'}},
  {
    id: 'doing',
    name: 'In progress',
    color: 'amber',
    worker: {kind: 'agent', name: 'Claude Code'},
  },
  {
    id: 'review',
    name: 'Review',
    color: 'indigo',
    worker: {kind: 'agent', name: 'Claude Code'},
  },
  {id: 'done', name: 'Done', color: 'green', worker: {kind: 'you'}},
];
const CARDS: Record<string, {title: string; state?: 'working' | 'failed'}> = {
  w1: {title: 'Auth settings screen', state: 'failed'},
  w2: {title: 'Users table'},
  w3: {title: 'Google OAuth client', state: 'working'},
  w4: {title: 'Callback route and state check'},
  w6: {title: 'Store refresh tokens'},
};

/** The Default workflow's board: drag a card, or focus one and press Space, then the arrows. */
export const DefaultBoard: Story = {
  decorators: Story => (
    <div className="bg-app">
      <Story />
    </div>
  ),
  render: function Render() {
    const [value, setValue] = useState<BoardColumns>({
      todo: ['w6', 'w4'],
      doing: ['w3', 'w2'],
      review: ['w1'],
      done: [],
    });
    const [adding, setAdding] = useState(false);
    return (
      <Board
        columns={COLUMNS}
        value={value}
        onMove={setValue}
        cardLabel={card => CARDS[card]?.title}
        renderCard={card => (
          <KanbanCard
            number={Number(card.slice(1))}
            title={CARDS[card]?.title ?? card}
            state={CARDS[card]?.state}
            tags={['auth']}
          />
        )}
        footer={column =>
          column === 'todo' &&
          (adding ? (
            <NewCard
              number={7}
              milestones={[
                {id: '1', mark: 'M1', label: 'Sign-in works'},
                {id: '2', mark: 'M2', label: 'Sessions survive a restart'},
              ]}
              goals={[
                {id: '1', mark: 'G1', label: 'People sign in with Google'},
                {id: '2', mark: 'G2', label: 'Tokens survive a restart'},
              ]}
              tags={[{id: 't1', label: 'auth'}]}
              onAdd={() => setAdding(false)}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <AddCard onClick={() => setAdding(true)} />
          ))
        }
      />
    );
  },
};
