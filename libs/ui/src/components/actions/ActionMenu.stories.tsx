import type {Meta, StoryObj} from '@storybook/react-vite';
import {CircleX, Pencil, RotateCcw, Trash2} from 'lucide-react';
import {ContextMenu, type MenuAction, MoreMenu} from './ActionMenu';

const OPEN: MenuAction[] = [
  {label: 'Edit task', icon: Pencil, onSelect: () => {}},
  {label: 'Cancel task…', icon: CircleX, onSelect: () => {}},
  {label: 'Remove task…', icon: Trash2, danger: true, onSelect: () => {}},
];

const CANCELLED: MenuAction[] = [
  {label: 'Restore task', icon: RotateCcw, onSelect: () => {}},
  {label: 'Remove task…', icon: Trash2, danger: true, onSelect: () => {}},
];

const meta = {
  title: 'Actions/Action menu',
  component: MoreMenu,
  args: {label: "TUK-12's actions", actions: OPEN},
} satisfies Meta<typeof MoreMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenTask: Story = {};

export const CancelledTask: Story = {args: {actions: CANCELLED}};

export const RightClick: Story = {
  render: () => (
    <ContextMenu actions={OPEN}>
      <div className="w-320 border border-line px-14 py-10 text-body text-fg-soft">
        Right-click TUK-12 Sign in with Google
      </div>
    </ContextMenu>
  ),
};
