import type {Meta, StoryObj} from '@storybook/react-vite';
import {Avatar} from './Avatar';

const meta = {
  title: 'Marks/Avatar',
  component: Avatar,
  args: {kind: 'you', label: 'You'},
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const You: Story = {};
export const Agent: Story = {
  args: {kind: 'agent', label: 'Claude Code', agent: 'claude-code'},
};
export const Board: Story = {args: {kind: 'board', label: 'The board'}};
export const Other: Story = {args: {kind: 'other', label: 'Claude Code on W1'}};
