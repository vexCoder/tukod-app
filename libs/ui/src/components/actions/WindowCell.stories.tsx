import type {Meta, StoryObj} from '@storybook/react-vite';
import {MessageSquare, Minus, Play, Plus, X} from 'lucide-react';
import {useState} from 'react';
import {WindowCell, WindowToggle} from './WindowCell';

const meta = {
  title: 'Actions/Window cell',
  component: WindowCell,
  args: {icon: Minus, label: 'Minimise'},
} satisfies Meta<typeof WindowCell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Add: Story = {
  args: {icon: Plus, label: 'New task', tone: 'accent'},
};
export const Start: Story = {
  args: {icon: Play, label: 'Start', tone: 'accent'},
};
export const Close: Story = {args: {icon: X, label: 'Close', tone: 'close'}};
/** The chat's toggle: pressed while the chat is open. */
export const Chat: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    return (
      <WindowToggle
        icon={MessageSquare}
        label="Chat"
        pressed={open}
        onPressedChange={setOpen}
      />
    );
  },
};
