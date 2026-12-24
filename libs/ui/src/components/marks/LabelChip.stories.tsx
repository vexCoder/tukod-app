import type {Meta, StoryObj} from '@storybook/react-vite';
import {LabelChip} from './LabelChip';

const meta = {
  title: 'Marks/LabelChip',
  component: LabelChip,
  args: {name: 'auth'},
} satisfies Meta<typeof LabelChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithCount: Story = {args: {name: 'api', count: 2}};
export const Removable: Story = {args: {name: 'db', onRemove: () => {}}};
export const Quiet: Story = {args: {name: 'api', quiet: true}};
