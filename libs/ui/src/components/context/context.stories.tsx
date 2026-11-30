import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ContextReportView} from './context';
import {ContextBreakdown} from './ContextBreakdown';
import {ContextChip, ContextMeter} from './ContextMeter';
import {ContextProperty} from './ContextProperty';

/** Claude Code's report of a 1M window, as tukod maps it. */
const REPORT: ContextReportView = {
  model: 'claude-opus-5-5',
  used: 538_400,
  size: 1_000_000,
  rows: [
    {name: 'System prompt', tokens: 4_100, kind: 'used'},
    {name: 'System tools', tokens: 18_900, kind: 'used'},
    {name: 'Memory files', tokens: 2_300, kind: 'used'},
    {name: 'Skills', tokens: 1_200, kind: 'used'},
    {name: 'Messages', tokens: 511_900, kind: 'used'},
    {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
    {name: 'Free space', tokens: 428_600, kind: 'free'},
    {name: 'MCP tools', tokens: 6_700, kind: 'deferred'},
  ],
  details: [
    {
      name: 'MCP tools',
      items: [
        {name: 'reddit_search', tokens: 1_400, from: 'reddit'},
        {name: 'reddit_thread', tokens: 1_200, from: 'reddit'},
        {name: 'synthesize_speech', tokens: 900, from: 'tts'},
        {name: 'list_assets', tokens: 800, from: 'spritefusion'},
        {name: 'get_pod', tokens: 700, from: 'runpod'},
        {name: 'list_pods', tokens: 700, from: 'runpod'},
        {name: 'create_pod', tokens: 600, from: 'runpod'},
        {name: 'delete_pod', tokens: 400, from: 'runpod'},
      ],
    },
    {
      name: 'Memory files',
      items: [
        {name: 'CLAUDE.md', tokens: 1_600, from: 'Project'},
        {name: '~/.claude/CLAUDE.md', tokens: 700, from: 'User'},
      ],
    },
  ],
};

const meta = {
  title: 'Context/Breakdown',
  component: ContextBreakdown,
  args: {
    who: 'In progress · Claude Code',
    report: REPORT,
    readAgo: '3 min ago',
  },
  decorators: Story => (
    <div className="bg-app p-24 font-sans text-fg">
      <Story />
    </div>
  ),
} satisfies Meta<typeof ContextBreakdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Read: Story = {args: {onRead: () => {}}};

export const Reading: Story = {args: {reading: true, onRead: () => {}}};

export const NeverRead: Story = {
  args: {
    report: null,
    live: {used: 19_334, size: 1_000_000},
    onRead: () => {},
  },
};

export const ReadAWhileAgo: Story = {
  args: {
    readAgo: '2 h ago',
    stale: true,
    live: {used: 610_000, size: 1_000_000},
    onRead: () => {},
  },
};

export const AnotherAgent: Story = {
  args: {
    who: 'Codex on W2',
    report: {
      model: null,
      used: 41_000,
      size: 128_000,
      rows: [
        {name: 'Input', tokens: 33_000, kind: 'used'},
        {name: 'Output', tokens: 8_000, kind: 'used'},
        {name: 'Free', tokens: 87_000, kind: 'free'},
      ],
      details: [],
    },
    onRead: () => {},
  },
};

export const TotalOnly: Story = {
  args: {
    who: 'Codex on W2',
    report: null,
    totalOnly: true,
    live: {used: 41_000, size: 128_000},
    onRead: () => {},
  },
};

export const NearFull: Story = {
  args: {
    report: {
      ...REPORT,
      used: 912_000,
      rows: [
        {name: 'System prompt', tokens: 4_100, kind: 'used'},
        {name: 'Messages', tokens: 907_900, kind: 'used'},
        {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
        {name: 'Free space', tokens: 55_000, kind: 'free'},
      ],
    },
    onRead: () => {},
  },
};

export const Meter: Story = {
  render: () => (
    <div className="flex flex-col gap-12">
      <ContextMeter usage={null} />
      <ContextMeter usage={{used: 19_334, size: 1_000_000}} />
      <ContextMeter usage={{used: 538_400, size: 1_000_000}} />
      <ContextMeter usage={{used: 912_000, size: 1_000_000}} />
    </div>
  ),
};

export const ChipInTheDock: Story = {
  render: () => (
    <div className="flex justify-end">
      <header className="flex h-46 w-360 items-center gap-8 border-b border-line pr-8 pl-14">
        <span className="flex-1 text-body font-semibold text-fg">Chat 3</span>
        <ContextChip
          usage={{used: 538_400, size: 1_000_000}}
          breakdown={
            <ContextBreakdown
              who="Chat 3"
              report={REPORT}
              readAgo="3 min ago"
              onRead={() => {}}
            />
          }
        />
        <span className="size-28" />
      </header>
    </div>
  ),
};

export const OnAWorkItem: Story = {
  render: function Render() {
    const [picked, setPicked] = useState<string | null>(null);
    return (
      <div className="flex justify-end">
        <aside className="flex w-320 flex-col gap-24 px-20 py-24">
          <ContextProperty
            entries={[
              {
                id: 's1',
                who: 'In progress · Claude Code on W3',
                usage: {used: 538_400, size: 1_000_000},
                report: REPORT,
                read: 'read 3 min ago',
              },
              {
                id: 's2',
                who: 'Review · Claude Code on W3',
                usage: {used: 19_334, size: 1_000_000},
                read: null,
              },
            ]}
            picked={picked}
            onPick={setPicked}
            onRead={() => {}}
            breakdown={id => (
              <ContextBreakdown
                who="Claude Code on W3"
                report={id === 's1' ? REPORT : null}
                live={id === 's2' ? {used: 19_334, size: 1_000_000} : null}
                readAgo="3 min ago"
                onRead={() => {}}
              />
            )}
          />
        </aside>
      </div>
    );
  },
};
