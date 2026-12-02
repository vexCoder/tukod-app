import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  ArrowRightLeft,
  Ban,
  Flag,
  LoaderCircle,
  Play,
  Send,
  Split,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import {useState} from 'react';
import {
  CanvasActions,
  type PaletteGroup,
  ValidityChip,
  ZoomBar,
} from './CanvasBars';
import {EditorTabs, FollowPicker} from './EditorBar';
import {GraphNode, NodeCode} from './GraphNode';
import {
  InspectorField,
  MessageField,
  NodeInspector,
  PromptPreview,
} from './NodeInspector';
import {NodePalette} from './NodePalette';
import {LoopStop} from '../work-item/LoopStop';
import {ProblemsPanel, RunPanel} from './SidePanels';

const GROUPS: PaletteGroup[] = [
  {
    kind: 'event',
    name: 'Events',
    note: 'start a run, send out the item',
    nodes: [
      {type: 'item_moved', label: 'On item moved', icon: Zap},
      {type: 'session_finished', label: 'On session finished', icon: Zap},
    ],
  },
  {
    kind: 'condition',
    name: 'Conditions',
    note: 'item in, out on true or false',
    nodes: [{type: 'column_is', label: 'Column is', icon: Split}],
  },
  {
    kind: 'action',
    name: 'Actions',
    note: 'item in, passed on',
    nodes: [
      {type: 'send', label: 'Send', icon: Send},
      {type: 'move', label: 'Move', icon: ArrowRightLeft},
      {type: 'refuse', label: 'Refuse', icon: Ban},
    ],
  },
];

const meta = {
  title: 'Workflow editor/Node',
  component: GraphNode,
  args: {
    kind: 'condition',
    icon: Split,
    name: 'Column is',
    ways: ['true', 'false'],
    input: true,
  },
  decorators: Story => (
    <div className="bg-app p-40">
      <Story />
    </div>
  ),
} satisfies Meta<typeof GraphNode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Condition: Story = {
  args: {
    children: (
      <>
        moved to <NodeCode>In progress</NodeCode>
      </>
    ),
  },
};
export const Start: Story = {
  args: {
    kind: 'event',
    icon: Play,
    name: 'Start',
    ways: ['out'],
    input: false,
    locked: true,
    children: 'each item in To do',
  },
};
export const End: Story = {
  args: {
    kind: 'event',
    icon: Flag,
    name: 'End',
    ways: [],
    input: false,
    locked: true,
  },
};
export const Here: Story = {
  args: {
    kind: 'action',
    icon: Send,
    name: 'Send',
    ways: ['out'],
    mark: 'here',
    tag: {
      icon: LoaderCircle,
      text: 'W2 is here · Build is working',
      tone: 'working',
      spin: true,
    },
    children: <NodeCode>Build</NodeCode>,
  },
};
export const Stopped: Story = {
  args: {
    kind: 'action',
    icon: Send,
    name: 'Send',
    ways: ['out'],
    mark: 'stopped',
    tag: {
      icon: TriangleAlert,
      text: 'Stopped after 5 rounds',
      tone: 'needs-you',
    },
  },
};
export const Bars: Story = {
  render: function Render() {
    const [zoom, setZoom] = useState(1);
    return (
      <div className="flex flex-col items-start gap-16">
        <CanvasActions
          groups={GROUPS}
          onAddNode={() => {}}
          onRename={() => {}}
          onDuplicate={() => {}}
          onRemove={() => {}}
        />
        <ValidityChip problems={2} onToggle={() => {}} />
        <ZoomBar
          zoom={zoom}
          onZoomOut={() => setZoom(z => z / 1.2)}
          onZoomIn={() => setZoom(z => z * 1.2)}
          onFit={() => setZoom(1)}
        />
        <EditorTabs
          tabs={[
            {value: 'canvas', label: 'Canvas'},
            {value: 'columns', label: 'Columns'},
            {value: 'agents', label: 'Agents'},
          ]}
          value="canvas"
          onValueChange={() => {}}
        />
        <FollowPicker
          items={[{number: 2, title: 'Users table'}]}
          value={2}
          onValueChange={() => {}}
        />
      </div>
    );
  },
};
export const Palette: Story = {
  render: () => (
    <div className="w-sidebar">
      <NodePalette groups={GROUPS} />
    </div>
  ),
};
export const SendInspector: Story = {
  render: function Render() {
    const [text, setText] = useState(
      'Do this item: {item.title}. {item.description}',
    );
    return (
      <div className="w-340">
        <NodeInspector
          kind="action"
          icon={Send}
          title="Send"
          description="Sends a message to one of the workflow's agents, then passes the item on."
          onRemove={() => {}}
        >
          <MessageField
            value={text}
            onValueChange={setText}
            blanks={['item.title', 'item.description', 'from', 'to']}
          />
          <PromptPreview
            title="Preview · as W2 gets it"
            parts={[
              {
                label: 'tukod · always',
                text: 'Your folders, the combined folder, your tools.',
              },
              {label: 'This message', text: 'Do this item: Users table.'},
            ]}
          />
          <InspectorField label="Then">
            The item goes on along its arrow.
          </InspectorField>
        </NodeInspector>
      </div>
    );
  },
};
export const Panels: Story = {
  render: () => (
    <div className="flex w-340 flex-col gap-40">
      <ProblemsPanel
        problems={[
          {
            title: 'No done column',
            why: 'Mark one of the columns as done.',
            level: 'error',
            fix: {label: 'Open Columns', onFix: () => {}},
          },
        ]}
        fine={['Start and End are on the canvas']}
      />
      <RunPanel
        number="W3"
        title="Review the schema"
        column={{name: 'Review', color: 'indigo'}}
        note="One run of Default, for this item."
        steps={[
          {time: '14:02', kind: 'event', name: 'On item moved'},
          {time: 'now', kind: 'now', name: 'Send', detail: 'to Reviewer'},
        ]}
      >
        <LoopStop
          rounds={5}
          note="Keep going allows 5 more rounds."
          onKeepGoing={() => {}}
          onStopHere={() => {}}
        >
          Reviewer has been sent W3 5 times without you stepping in. Keep going?
        </LoopStop>
      </RunPanel>
    </div>
  ),
};
