import type {Meta, StoryObj} from '@storybook/react-vite';
import {Bot, Plus} from 'lucide-react';
import {useState} from 'react';
import {TextAction} from '../actions/TextAction';
import {Checkbox, RadioOptions} from '../forms/Choice';
import {CanvasLayout} from '../../layout/CanvasLayout';
import {Segmented} from '../forms/Segmented';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {
  CanvasActions,
  ColorSwatches,
  ColumnCard,
  Inspector,
  InspectorField,
  PromptField,
  WayOut,
  ZoomBar,
} from './Workflow';

const meta = {
  title: 'Workflow editor/Parts',
  component: ColumnCard,
  args: {name: 'In progress', color: 'amber', worker: 'agent', picked: true},
  decorators: Story => (
    <div className="bg-app p-16">
      <Story />
    </div>
  ),
} satisfies Meta<typeof ColumnCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Picked: Story = {};
export const Default: Story = {
  args: {name: 'Review', color: 'indigo', picked: false},
};
export const Actions: Story = {
  render: () => (
    <CanvasActions
      onAddColumn={() => {}}
      onRename={() => {}}
      onRemove={() => {}}
    />
  ),
};
/** On a task's board: Save as workflow in place of Rename and Remove. */
export const BoardActions: Story = {
  render: () => (
    <CanvasActions board onAddColumn={() => {}} onSaveAs={() => {}} />
  ),
};
export const Zoom: Story = {
  render: function Render() {
    const [zoom, setZoom] = useState(1);
    return (
      <ZoomBar
        zoom={zoom}
        onZoomOut={() => setZoom(z => z / 1.2)}
        onZoomIn={() => setZoom(z => z * 1.2)}
        onFit={() => setZoom(1)}
      />
    );
  },
};

export const ColumnInspector: Story = {
  render: function Render() {
    const [color, setColor] = useState<ColumnColor>('amber');
    const [worker, setWorker] = useState<'agent' | 'you'>('agent');
    const [category, setCategory] = useState('started');
    const [prompt, setPrompt] = useState(
      'Do this work item: make the change in your folder, write and run its tests, and mark each of its test cases with set_test_result.',
    );
    const [canEdit, setCanEdit] = useState(true);
    const [session, setSession] = useState<string | null>('item');
    const [name, setName] = useState('In progress');
    return (
      <div className="h-[900px]">
        <CanvasLayout
          label="Canvas"
          side={
            <Inspector
              title={name}
              onRename={next => setName(next.trim())}
              mark={<ColumnMark color={color} />}
              onRemove={() => {}}
            >
              <InspectorField label="Colour">
                <ColorSwatches value={color} onValueChange={setColor} />
              </InspectorField>
              <Segmented
                label="Who works it"
                options={[
                  {value: 'agent', label: 'Claude Code', icon: Bot},
                  {value: 'you', label: 'You'},
                ]}
                value={worker}
                onValueChange={setWorker}
              />
              <Segmented
                label="Counts as"
                options={[
                  {value: 'unstarted', label: 'Not started'},
                  {value: 'started', label: 'Started'},
                  {value: 'done', label: 'Done'},
                ]}
                value={category}
                onValueChange={setCategory}
              />
              <PromptField
                label="Prompt"
                value={prompt}
                onValueChange={setPrompt}
                hint="Sent to Claude Code each time a work item comes in"
              />
              <InspectorField
                label="Claude Code can"
                hint="Off, it can only read"
              >
                <Checkbox checked={canEdit} onCheckedChange={setCanEdit}>
                  Edit code and run commands
                </Checkbox>
              </InspectorField>
              <InspectorField label="Works in">
                <RadioOptions
                  label="Works in"
                  value={session}
                  onValueChange={setSession}
                  options={[
                    {
                      value: 'item',
                      label: 'The work item’s own session',
                      description: 'One story across the columns',
                    },
                    {value: 'column', label: 'One this column keeps for it'},
                    {
                      value: 'each_time',
                      label: 'A new one each time it comes in',
                    },
                  ]}
                />
              </InspectorField>
              <InspectorField
                label="When a work item arrives"
                hint="Nothing yet"
              >
                <TextAction kind="add" icon={Plus}>
                  Approve, or tell the agent
                </TextAction>
              </InspectorField>
              <InspectorField label="Ways out">
                <WayOut
                  icon={Bot}
                  name="Finish"
                  to="Review"
                  hint="when Claude Code finishes, after 1 check"
                />
              </InspectorField>
            </Inspector>
          }
        >
          <div />
        </CanvasLayout>
      </div>
    );
  },
};
