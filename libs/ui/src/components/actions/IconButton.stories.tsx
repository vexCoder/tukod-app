import type {Meta, StoryObj} from '@storybook/react-vite';
import {Pencil, X} from 'lucide-react';
import {IconButton} from './IconButton';

const meta = {
  title: 'Actions/Icon button',
  component: IconButton,
  args: {icon: X, label: 'Remove W:\\Projects\\docs'},
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Remove: Story = {};

export const Edit: Story = {
  args: {icon: Pencil, label: 'Edit Never call Xero'},
};

export const Disabled: Story = {args: {disabled: true}};
