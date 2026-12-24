import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Filter, type FilterOption} from './Filter';

const LABELS: FilterOption[] = [
  {value: 't1', label: 'api', count: 2},
  {value: 't2', label: 'auth', count: 1},
  {value: 't3', label: 'db', count: 2},
  {value: 't4', label: 'ui', count: 2},
];

function Kept({start}: {start: string[]}) {
  const [value, setValue] = useState(start);
  return (
    <Filter
      label="Labels"
      options={LABELS}
      value={value}
      onValueChange={setValue}
    />
  );
}

const meta = {
  title: 'Marks/Filter',
  component: Kept,
  args: {start: []},
} satisfies Meta<typeof Kept>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const WithValues: Story = {args: {start: ['t1', 't2']}};
