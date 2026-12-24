import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleQuestionMark, Plus} from 'lucide-react';
import {useState} from 'react';
import {Icon} from '../base/Icon';
import {ColumnMark} from '../marks/ColumnMark';
import {CommandPalette} from './CommandPalette';

const meta = {
  title: 'Overlays/Command palette',
  component: CommandPalette,
  args: {
    open: true,
    onOpenChange: () => {},
    words: 'sign',
    onWordsChange: () => {},
    onPick: () => {},
    onMore: () => {},
    sections: [
      {
        id: 'tasks',
        title: 'Tasks',
        rows: [
          {
            id: 't12',
            mark: <ColumnMark color="amber" decorative />,
            number: 'TUK-12',
            text: 'Sign in with Google',
            where: 'In progress',
            kind: 'Task',
          },
          {
            id: 'q3',
            mark: <Icon icon={CircleQuestionMark} className="text-needs-you" />,
            number: 'Q3',
            text: 'Should signing out clear every device?',
            where: 'TUK-12',
            kind: 'Question',
          },
        ],
        more: 4,
      },
      {
        id: 'actions',
        title: 'Actions',
        rows: [
          {
            id: 'new',
            mark: <Icon icon={Plus} />,
            text: 'New task',
            typed: 'sign',
          },
        ],
      },
    ],
  },
} satisfies Meta<typeof CommandPalette>;

export default meta;

export const Found: StoryObj<typeof meta> = {
  render: function Render(args) {
    const [words, setWords] = useState(args.words);
    return <CommandPalette {...args} words={words} onWordsChange={setWords} />;
  },
};
