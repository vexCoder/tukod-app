import type {Meta, StoryObj} from '@storybook/react-vite';
import {AgentLogo} from './AgentLogo';

const meta = {
  title: 'Marks/AgentLogo',
  component: AgentLogo,
  args: {agent: 'claude-code', size: 16},
} satisfies Meta<typeof AgentLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ClaudeCode: Story = {};
export const Antigravity: Story = {args: {agent: 'antigravity'}};
export const Unknown: Story = {args: {agent: 'codex'}};
