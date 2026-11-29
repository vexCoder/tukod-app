import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  List,
  ListChecks,
  ListOrdered,
  MessageSquare,
  Minus,
  NotebookText,
  Play,
  Plus,
  Search,
  Settings,
  Square,
  SquareKanban,
  Workflow,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {WindowCell, WindowToggle} from '../components/actions/WindowCell';
import {Filter} from '../components/marks/Filter';
import {ChatHeader} from '../components/navigation/ChatHeader';
import {RailButton, RailProject} from '../components/navigation/RailSlot';
import {
  SidebarItem,
  SidebarSection,
  SidebarTask,
} from '../components/navigation/SidebarItem';
import {
  BackButton,
  PageTitle,
  WindowBar,
} from '../components/navigation/WindowBar';
import {AppShell} from './AppShell';
import {Rail} from './Rail';
import {Sidebar} from './Sidebar';

function Frame({chatOpen: startOpen}: {chatOpen: boolean}) {
  const [chatOpen, setChatOpen] = useState(startOpen);
  const [tags, setTags] = useState(['api', 'auth']);
  const [chatId, setChatId] = useState('c3');
  const windowCells = (
    <>
      <WindowCell icon={Minus} label="Minimise" />
      <WindowCell icon={Square} label="Maximise" />
      <WindowCell icon={X} label="Close" tone="close" />
    </>
  );
  return (
    <AppShell
      rail={
        <Rail
          footer={
            <>
              <RailButton icon={Workflow} label="Workflows" />
              <RailButton icon={Settings} label="Settings" />
            </>
          }
        >
          <RailProject projectKey="TUK" name="tukod" open activity="working" />
          <RailProject projectKey="LHQ" name="linkhq" />
          <RailProject projectKey="PIX" name="pixel" activity="needs-you" />
          <RailButton icon={Plus} label="Add project" />
        </Rail>
      }
      sidebar={
        <Sidebar
          title="tukod"
          branch="dev"
          actions={
            <>
              <WindowCell icon={Search} label="Search" className="h-26 w-26" />
              <WindowCell icon={Plus} label="New task" className="h-26 w-26" />
            </>
          }
        >
          <SidebarItem icon={MessageSquare} label="Chats" count={3} />
          <SidebarItem icon={ListChecks} label="Tasks" count={12} />
          <SidebarSection title="Project">
            <SidebarItem icon={NotebookText} label="Overview" />
            <SidebarItem icon={List} label="Facts" />
          </SidebarSection>
          <SidebarSection title="Tasks">
            <SidebarTask taskKey="TUK-12" title="Google auth" defaultOpen>
              <SidebarItem icon={ListOrdered} label="Plan" nested />
              <SidebarItem icon={SquareKanban} label="Board" nested open />
            </SidebarTask>
            <SidebarTask
              taskKey="TUK-9"
              title="Stop test runs outliving the board"
            >
              <SidebarItem icon={ListOrdered} label="Plan" nested />
            </SidebarTask>
          </SidebarSection>
        </Sidebar>
      }
      bar={
        <WindowBar
          cells={
            <>
              <WindowCell icon={Play} label="Start" tone="accent" />
              <WindowToggle
                icon={MessageSquare}
                label="Chat"
                pressed={chatOpen}
                onPressedChange={setChatOpen}
              />
              {windowCells}
            </>
          }
        >
          <Filter
            label="Tags"
            options={['api', 'auth', 'db', 'ui'].map(t => ({
              value: t,
              label: t,
            }))}
            value={tags}
            onValueChange={setTags}
          />
          <Filter
            label="Columns"
            options={[]}
            value={[]}
            onValueChange={() => {}}
          />
        </WindowBar>
      }
      chat={
        chatOpen ? (
          <ChatHeader
            chats={[
              {id: 'c3', title: 'Chat 3', status: 'working'},
              {id: 'c2', title: 'Chat 2', status: 'idle'},
            ]}
            chatId={chatId}
            onChatChange={setChatId}
            onNewChat={() => {}}
          />
        ) : undefined
      }
    >
      <p className="p-20 text-faint">The board goes here.</p>
    </AppShell>
  );
}

const meta = {
  title: 'Layout/App shell',
  component: Frame,
  args: {chatOpen: true},
  parameters: {layout: 'fullscreen'},
} satisfies Meta<typeof Frame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MainLayout: Story = {};
export const ChatClosed: Story = {args: {chatOpen: false}};

/** The window bar on a list, and on a full page. */
export const WindowBars: Story = {
  render: () => (
    <div className="flex flex-col gap-24">
      <WindowBar
        cells={<WindowCell icon={Plus} label="New task" tone="accent" />}
      >
        <PageTitle title="Tasks" count={12}>
          <Filter
            label="Type"
            options={[]}
            value={[]}
            onValueChange={() => {}}
          />
        </PageTitle>
      </WindowBar>
      <WindowBar cells={<WindowCell icon={Play} label="Start" tone="accent" />}>
        <BackButton to="Board" />
      </WindowBar>
    </div>
  ),
};
