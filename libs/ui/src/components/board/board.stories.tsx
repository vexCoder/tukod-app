import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleX, Terminal, TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {EventLine} from '../lists/EventLine';
import {Board, type BoardColumnInfo} from './Board';
import type {BoardColumns} from './board.primitive';
import {KanbanCard} from './KanbanCard';
import {AddCard} from './AddCard';

const meta = {
  title: 'Board/Kanban card',
  component: KanbanCard,
  args: {id: 'TUK-6', title: 'Store refresh tokens'},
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
  },
};

export const Working: Story = {
  args: {
    id: 'TUK-3',
    title: 'Google OAuth client',
    state: 'working',
    description:
      'Consent URL, token swap and refresh; tokens never reach the logs',
    tests: {passed: 2, total: 4},
    event: (
      <EventLine tone="working" icon={Terminal}>
        Ran pnpm test · fixing the refresh body so it sends refresh_token…
      </EventLine>
    ),
  },
};

export const Failed: Story = {
  args: {
    id: 'TUK-1',
    title: 'Auth settings screen',
    state: 'failed',
    description: 'Pick the provider and see who is signed in',
    tests: {passed: 3, total: 3},
    event: (
      <EventLine tone="failed" icon={CircleX}>
        Check failed · pnpm lint, exit 1
      </EventLine>
    ),
  },
};

export const NeedsYou: Story = {
  args: {
    id: 'TUK-2',
    title: 'Users table',
    description: 'The users table and its repository',
    tests: {passed: 1, total: 2},
    event: (
      <EventLine tone="needs-you" icon={TriangleAlert} code="pnpm db:migrate">
        Asks to run
      </EventLine>
    ),
  },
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
    return (
      <Board
        columns={COLUMNS}
        value={value}
        onMove={setValue}
        cardLabel={card => CARDS[card]?.title}
        renderCard={card => (
          <KanbanCard
            id={`TUK-${card.slice(1)}`}
            title={CARDS[card]?.title ?? card}
            state={CARDS[card]?.state}
            items={{done: 1, total: 3}}
            type="feat"
          />
        )}
        footer={column => column === 'todo' && <AddCard onClick={() => {}} />}
      />
    );
  },
};
