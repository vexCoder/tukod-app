import type {Meta, StoryObj} from '@storybook/react-vite';
import {TextAction} from './TextAction';

const meta = {
  title: 'Actions/Text action',
  component: TextAction,
  args: {children: 'Save'},
} satisfies Meta<typeof TextAction>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Save: Story = {};
export const Add: Story = {args: {kind: 'add', children: 'Add goal'}};
export const Link: Story = {args: {kind: 'link', children: 'Edit workflows'}};
