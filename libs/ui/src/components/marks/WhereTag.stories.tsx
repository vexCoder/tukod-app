import type {Meta, StoryObj} from '@storybook/react-vite';
import {WhereTag} from './WhereTag';

const meta = {
  title: 'Marks/Where tag',
  component: WhereTag,
  args: {on: 'TUK-12', place: 'Board'},
} satisfies Meta<typeof WhereTag>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const InTheComposer: Story = {
  args: {
    on: 'rule.never-call-xero',
    code: true,
    place: 'Overview',
    onRemove: () => {},
  },
};
