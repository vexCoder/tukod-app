import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleCheck, Folder, MessageSquare} from 'lucide-react';
import {Icon} from './Icon';

const meta = {
  title: 'Base/Icon',
  component: Icon,
  args: {icon: Folder},
} satisfies Meta<typeof Icon>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 12 for events and meta. */
export const Small: Story = {args: {size: 12, icon: CircleCheck}};
/** 14 for rows and buttons. */
export const Row: Story = {args: {size: 14}};
/** 16 for the frame. */
export const Frame: Story = {args: {size: 16, icon: MessageSquare}};
/** 28 for empty states. */
export const Empty: Story = {args: {size: 28}};
