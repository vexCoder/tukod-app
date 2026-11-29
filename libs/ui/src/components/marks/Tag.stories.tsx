import type {Meta, StoryObj} from '@storybook/react-vite';
import {Tag} from './Tag';

const meta = {
  title: 'Marks/Tag',
  component: Tag,
  args: {name: 'auth'},
} satisfies Meta<typeof Tag>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithCount: Story = {args: {name: 'api', count: 2}};
export const Removable: Story = {args: {name: 'db', onRemove: () => {}}};
export const Quiet: Story = {args: {name: 'api', quiet: true}};
