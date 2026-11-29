import type {Meta, StoryObj} from '@storybook/react-vite';
import {Key} from './Key';

const meta = {
  title: 'Marks/Key',
  component: Key,
  args: {children: 'Esc'},
} satisfies Meta<typeof Key>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Esc: Story = {};
export const Enter: Story = {args: {children: 'Enter'}};
