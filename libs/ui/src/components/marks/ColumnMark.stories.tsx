import type {Meta, StoryObj} from '@storybook/react-vite';
import {COLUMN_COLORS, ColumnMark} from './ColumnMark';

const meta = {
  title: 'Marks/Column mark',
  component: ColumnMark,
  args: {color: 'amber', children: 'In progress'},
} satisfies Meta<typeof ColumnMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Alone: Story = {args: {children: undefined}};
/** The backend's ten names. */
export const Palette: Story = {
  render: () => (
    <div className="flex gap-28">
      {COLUMN_COLORS.map(color => (
        <ColumnMark key={color} color={color}>
          {color}
        </ColumnMark>
      ))}
    </div>
  ),
};
