import type {Meta, StoryObj} from '@storybook/react-vite';
import {FolderGit2, ListChecks, MousePointerClick, Tag} from 'lucide-react';
import type {ReactNode} from 'react';
import {Icon} from '../components/base/Icon';
import {ListGroup} from '../components/lists/ListGroup';
import {ListRow} from '../components/lists/ListRow';
import {EmptyState} from '../components/overlays/EmptyState';
import {Properties, Property} from '../components/work-item/WorkItemParts';
import {BoardLayout} from './BoardLayout';
import {CanvasLayout} from './CanvasLayout';
import {CenteredLayout} from './CenteredLayout';
import {DocumentLayout} from './DocumentLayout';
import {EmptyLayout} from './EmptyLayout';
import {ListLayout} from './ListLayout';
import {SplitLayout} from './SplitLayout';

/** The page area: under the window bar, between the sidebar and the chat. */
function PageArea({children}: {children: ReactNode}) {
  return (
    <div className="h-[600px] w-[1152px] overflow-auto bg-app font-sans text-body text-fg">
      {children}
    </div>
  );
}

/** A stand-in for what a screen puts in a region. */
function Filler({children, tall}: {children: ReactNode; tall?: boolean}) {
  return (
    <div
      className={`flex items-center justify-center border border-dashed border-dash text-small text-faint ${tall ? 'h-[1200px]' : 'h-80'}`}
    >
      {children}
    </div>
  );
}

const meta = {
  title: 'Layout/Screens',
  component: ListLayout,
  decorators: Story => (
    <PageArea>
      <Story />
    </PageArea>
  ),
} satisfies Meta<typeof ListLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const List: Story = {
  render: () => (
    <ListLayout notice="The label auth is in use">
      <ListGroup title="In progress" count={2}>
        <ListRow icon={<Icon icon={Tag} />} title="Google auth" />
        <ListRow icon={<Icon icon={Tag} />} title="Board" />
      </ListGroup>
    </ListLayout>
  ),
};

export const ListWithNothingYet: Story = {
  render: () => (
    <ListLayout
      empty={
        <EmptyState icon={ListChecks} title="No tasks yet">
          A task is planned with Claude Code, then worked across its own board.
        </EmptyState>
      }
    />
  ),
};

export const Empty: Story = {
  render: () => (
    <EmptyLayout>
      <EmptyState icon={ListChecks} title="This task is gone">
        It was removed, or its link is from somewhere else.
      </EmptyState>
    </EmptyLayout>
  ),
};

export const Document: Story = {
  render: () => (
    <DocumentLayout
      notice="Start is off until a column has a prompt"
      head={<Filler>Head: meta line, title, labelled text</Filler>}
    >
      <Filler>Questions</Filler>
      <Filler>Goals</Filler>
      <Filler>Milestones</Filler>
    </DocumentLayout>
  ),
};

export const Split: Story = {
  render: () => (
    <SplitLayout
      label="W1 Refresh tokens"
      side={
        <Properties>
          <Property label="Status">
            <p>In progress</p>
          </Property>
          <Property label="Approval">
            <p>Not approved</p>
          </Property>
        </Properties>
      }
    >
      <Filler>Head</Filler>
      <Filler tall>Test cases, changes and comments, scrolling</Filler>
    </SplitLayout>
  ),
};

export const Board: Story = {
  render: () => (
    <BoardLayout notice={['W2 didn’t start: Todo has no prompt']}>
      <Filler tall>Columns</Filler>
    </BoardLayout>
  ),
};

export const Canvas: Story = {
  render: () => (
    <CanvasLayout
      label="Canvas"
      topLeft={<Filler>Actions</Filler>}
      hint={
        <p className="flex items-center gap-6 text-small text-faint">
          <Icon icon={MousePointerClick} size={12} />
          Drag from a handle to another column to add a transition
        </p>
      }
      bottomRight={<Filler>Zoom</Filler>}
      side={<Filler>Inspector</Filler>}
    >
      <div className="size-full" />
    </CanvasLayout>
  ),
};

export const Centered: Story = {
  render: () => (
    <CenteredLayout labelledBy="welcome">
      <Icon icon={FolderGit2} size={28} className="text-faint" />
      <h1 id="welcome" className="text-title font-semibold text-fg">
        Add your first project
      </h1>
      <p className="max-w-440 text-body text-muted">
        Point tukod at a git repo.
      </p>
    </CenteredLayout>
  ),
};
