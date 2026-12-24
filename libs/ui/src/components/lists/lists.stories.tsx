import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  Brain,
  CircleCheck,
  CircleHelp,
  CircleX,
  Folder,
  ListChecks,
  Pencil,
  ScrollText,
  Tag as LabelIcon,
  Terminal,
  TriangleAlert,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {Button} from '../actions/Button';
import {Icon} from '../base/Icon';
import {TextField} from '../forms/TextField';
import {Status} from '../marks/Status';
import {AddRow} from './AddRow';
import {EventLine} from './EventLine';
import {ListEditor} from './ListEditor';
import {ListGroup} from './ListGroup';
import {ListRow, RowMeta} from './ListRow';
import {SlideIn, SlideList} from './SlideList';

const meta = {
  title: 'Lists/List',
  component: ListRow,
  args: {title: 'Google auth'},
  decorators: Story => (
    <div className="w-760">
      <Story />
    </div>
  ),
} satisfies Meta<typeof ListRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Tasks: Story = {
  render: () => (
    <>
      <ListGroup
        icon={<Status status="in_progress" iconOnly />}
        title="In progress"
        count={2}
      >
        <ListRow
          icon={<Status status="in_progress" iconOnly />}
          id="TUK-12"
          title="Google auth"
          onOpen={() => {}}
          line={
            <EventLine tone="failed" icon={CircleX} of="W1">
              Check failed · pnpm lint, exit 1
            </EventLine>
          }
          meta={
            <>
              <RowMeta icon={ListChecks} label="work items">
                1/6
              </RowMeta>
              <RowMeta mono>feat</RowMeta>
              <RowMeta>12m</RowMeta>
            </>
          }
        />
        <ListRow
          icon={<Status status="archived" iconOnly />}
          id="TUK-5"
          title="A worktree for each task"
          onOpen={() => {}}
          meta={
            <>
              <RowMeta icon={ListChecks} done label="work items">
                4/4
              </RowMeta>
              <RowMeta mono>feat</RowMeta>
              <RowMeta>3d</RowMeta>
            </>
          }
        />
      </ListGroup>
      <ListGroup
        icon={<Status status="cancelled" iconOnly />}
        title="Cancelled"
        count={1}
        defaultOpen={false}
      >
        <ListRow
          id="TUK-3"
          title="An old idea"
          onOpen={() => {}}
          // No work items: the empty cell keeps the columns after it in line.
          meta={
            <>
              <RowMeta width={48} icon={ListChecks} label="work items" />
              <RowMeta width={40} mono>
                chore
              </RowMeta>
              <RowMeta width={28}>2w</RowMeta>
            </>
          }
        />
      </ListGroup>
    </>
  ),
};

export const Labels: Story = {
  render: () => (
    <ListRow
      icon={<Icon icon={LabelIcon} className="text-muted" />}
      title="api"
      onOpen={() => {}}
      line={
        <EventLine tone="quiet">Never call Xero · src/api/routers</EventLine>
      }
      meta={
        <>
          <RowMeta icon={ScrollText} label="facts">
            2
          </RowMeta>
          <RowMeta icon={ListChecks} label="work items">
            3
          </RowMeta>
        </>
      }
      actions={
        <>
          <button type="button" aria-label="Rename api">
            <Icon icon={Pencil} size={12} />
          </button>
          <button type="button" aria-label="Remove api">
            <Icon icon={X} />
          </button>
        </>
      }
    />
  ),
};

export const Chats: Story = {
  render: () => (
    <ListRow
      icon={<Status status="working" iconOnly />}
      id="Chat 3"
      title="How does the board pick a column’s session?"
      open
      onOpen={() => {}}
      line={
        <EventLine tone="working" icon={Brain}>
          Thinking · The board service writes each move…
        </EventLine>
      }
      meta={<RowMeta>1m</RowMeta>}
    />
  ),
};

export const Folders: Story = {
  render: () => (
    <ListGroup
      icon={<Icon icon={Folder} className="text-muted" />}
      title="Other folders"
      count={1}
      note="in this order"
    >
      <ListRow
        icon={<Icon icon={Folder} className="text-muted" />}
        title="W:\work\plans\tukod"
        mono
      />
      <AddRow label="Add folder" onAdd={() => {}} />
    </ListGroup>
  ),
};

export const EventLines: Story = {
  render: () => (
    <div className="flex flex-col gap-12">
      <EventLine tone="failed" icon={CircleX} of="W1">
        Check failed · pnpm lint, exit 1
      </EventLine>
      <EventLine
        tone="needs-you"
        icon={TriangleAlert}
        of="W2"
        code="pnpm db:migrate"
      >
        Asks to run
      </EventLine>
      <EventLine tone="needs-you" icon={CircleHelp} of="Q2">
        Which scopes do we ask for?
      </EventLine>
      <EventLine tone="needs-you" icon={CircleCheck}>
        3 work items wait for your OK
      </EventLine>
      <EventLine tone="working" icon={Terminal} of="W3">
        Ran pnpm test · fixing the refresh body…
      </EventLine>
      <EventLine tone="quiet">Wrote down 9 facts and 4 labels.</EventLine>
    </div>
  ),
};

export const SlidingIn: Story = {
  render: function Render() {
    const [goals, setGoals] = useState(['Google auth', 'Board']);
    const [next, setNext] = useState(1);
    return (
      <div className="flex flex-col gap-12">
        <div className="flex gap-8">
          <Button
            onClick={() => {
              setGoals([...goals, `Goal ${next}`]);
              setNext(next + 1);
            }}
          >
            Add
          </Button>
          <Button kind="outline" onClick={() => setGoals(goals.slice(1))}>
            Remove first
          </Button>
        </div>
        <ul className="flex flex-col gap-4">
          <SlideList>
            {goals.map(goal => (
              <SlideIn key={goal} as="li">
                <ListRow title={goal} />
              </SlideIn>
            ))}
          </SlideList>
        </ul>
      </div>
    );
  },
};

export const EditingInPlace: Story = {
  render: function Render() {
    const [name, setName] = useState('google-oauth');
    return (
      <ListEditor
        icon={LabelIcon}
        hint="Its 1 work item keeps it, under the new name"
        confirmLabel="Rename"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <TextField
          label="Name"
          value={name}
          onValueChange={setName}
          autoFocus
        />
      </ListEditor>
    );
  },
};
