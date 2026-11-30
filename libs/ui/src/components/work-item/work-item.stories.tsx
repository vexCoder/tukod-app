import type {Meta, StoryObj} from '@storybook/react-vite';
import {Bot, Check, Milestone, Pencil, Target} from 'lucide-react';
import {Icon} from '../base/Icon';
import {Tag} from '../marks/Tag';
import {Changes, Outcome, Properties, Property} from './WorkItemParts';
import {SplitLayout} from '../../layout/SplitLayout';

const meta = {
  title: 'Work item/Parts',
  component: Changes,
  args: {
    live: 'Claude Code',
    open: ['src/google-client.ts'],
    files: [
      {
        path: 'src/google-client.ts',
        added: 48,
        removed: 1,
        hunks: [
          {
            header: '@@ -84,7 +84,9 @@ export class GoogleClient',
            lines: [
              {kind: 'context', text: '  async refresh(token: Token) {'},
              {kind: 'context', text: '    const body = new URLSearchParams({'},
              {kind: 'remove', text: "      grant_type: 'refresh',"},
              {kind: 'add', text: "      grant_type: 'refresh_token',"},
              {kind: 'add', text: '      refresh_token: token.refresh,'},
              {kind: 'context', text: '    });'},
            ],
          },
        ],
      },
      {path: 'src/google-client.test.ts', added: 12, removed: 0},
      {path: 'src/index.ts', added: 2, removed: 3},
    ],
  },
  decorators: Story => (
    <div className="w-720 bg-app p-16">
      <Story />
    </div>
  ),
} satisfies Meta<typeof Changes>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChangesSoFar: Story = {};

export const AnOutcome: Story = {
  render: () => (
    <Outcome by="Claude Code">
      GoogleClient builds the consent URL, swaps codes for tokens and refreshes
      them. The callback route checks state before it sets the session.
    </Outcome>
  ),
};

export const ItsProperties: Story = {
  render: () => (
    <SplitLayout
      label="W1 Refresh tokens"
      side={
        <Properties>
          <Property label="Status">
            <p className="text-body">
              <span className="font-semibold text-fg">In progress</span>{' '}
              <span className="text-small text-muted">
                · Claude Code is working
              </span>
            </p>
            <p className="flex items-center gap-6 text-small text-faint">
              <Icon icon={Pencil} size={12} />
              Claude Code can change code here
            </p>
          </Property>
          <Property label="Move to">
            <p className="text-small text-faint">Nothing you move from here</p>
            <p className="flex gap-6 text-small text-faint">
              <Icon icon={Bot} size={12} className="mt-2" />
              Goes to Review by itself when Claude Code finishes and pnpm lint
              passes.
            </p>
          </Property>
          <Property label="Approval">
            <p className="flex items-center text-body text-muted">
              <span className="flex-1">Not approved</span>
              <span className="flex items-center gap-6 text-small text-fg-soft">
                <Icon icon={Check} size={12} />
                Approve
              </span>
            </p>
          </Property>
          <Property label="Milestone">
            <p className="flex items-center gap-8 text-body text-fg-soft">
              <Icon icon={Milestone} className="text-muted" />
              <span className="font-mono text-small text-faint">M1</span>
              Sign-in works
            </p>
          </Property>
          <Property label="Goals">
            <p className="flex items-center gap-8 text-body text-fg-soft">
              <Icon icon={Target} className="text-muted" />
              <span className="font-mono text-small text-faint">G1</span>
              People sign in with Google
            </p>
          </Property>
          <Property label="Tags">
            <span className="flex gap-4">
              <Tag name="api" />
              <Tag name="auth" />
            </span>
          </Property>
        </Properties>
      }
    >
      <p className="text-body text-muted">The work item’s page.</p>
    </SplitLayout>
  ),
};
