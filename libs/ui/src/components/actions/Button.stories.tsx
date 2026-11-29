import type {Meta, StoryObj} from '@storybook/react-vite';
import {OctagonX} from 'lucide-react';
import {Button} from './Button';

const meta = {
  title: 'Actions/Button',
  component: Button,
  args: {children: 'Add project'},
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {args: {kind: 'primary', keyHint: 'Enter'}};
export const Plain: Story = {args: {children: 'Cancel', keyHint: 'Esc'}};
export const Danger: Story = {
  args: {kind: 'danger', children: 'Remove task', keyHint: 'Enter'},
};
export const Outline: Story = {
  args: {kind: 'outline', children: 'Stop all turns', icon: OctagonX},
};
export const Disabled: Story = {args: {kind: 'primary', disabled: true}};
/** Pending while its action runs: press it, and presses are ignored for two seconds. */
export const Pending: Story = {
  args: {
    kind: 'primary',
    children: 'Save',
    onClick: () => new Promise(resolve => setTimeout(resolve, 2000)),
  },
};
