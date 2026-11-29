import type {Meta, StoryObj} from '@storybook/react-vite';
import {Status} from './Status';

const meta = {
  title: 'Marks/Status',
  component: Status,
  args: {status: 'in_progress'},
} satisfies Meta<typeof Status>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const IconOnly: Story = {args: {status: 'waiting', iconOnly: true}};
/** A task's statuses, then a chat's. */
export const All: Story = {
  render: () => (
    <div className="flex gap-28">
      {(
        [
          'planning',
          'in_progress',
          'done',
          'approved',
          'cancelled',
          'working',
          'waiting',
          'idle',
        ] as const
      ).map(status => (
        <Status key={status} status={status} />
      ))}
    </div>
  ),
};
