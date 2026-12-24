import type {Meta, StoryObj} from '@storybook/react-vite';
import {
  ArrowRightLeft,
  Brain,
  CircleCheck,
  CircleHelp,
  CircleX,
  FileText,
  ListChecks,
  Search,
  Terminal,
  TriangleAlert,
} from 'lucide-react';
import {useState} from 'react';
import type {ChatStatus} from '../marks/Status';
import {WhereTag} from '../marks/WhereTag';
import {ChatHeader} from '../navigation/ChatHeader';
import {
  Activity,
  ChatEvent,
  Command,
  Mono,
  Moved,
  Output,
  PermissionPrompt,
  PlanSteps,
  Thinking,
  Took,
  Verb,
} from './ChatEvent';
import {ChatScroll} from './ChatScroll';
import {CodeBlock} from './CodeBlock';
import {Composer} from './Composer';
import {Message} from './Message';
import {QueuedMessage} from './QueuedMessage';
import {CallFold, CallLine, CommandDetail} from './ToolCalls';

function Conversation({status}: {status: ChatStatus}) {
  const [text, setText] = useState('');
  return (
    <div className="flex h-[900px] w-dock flex-col border-l border-line bg-app">
      <ChatHeader
        chats={[
          {id: 'c3', title: 'Chat 3', status, when: 'now'},
          {id: 'c4', title: 'New chat', untitled: true, when: '2m'},
          {id: 'c2', title: 'Plan the deploy', status: 'idle', when: '3h'},
        ]}
        chatId="c3"
        onChatChange={() => {}}
        onNewChat={() => {}}
      />
      <ChatScroll label="Chat 3">
        <Message
          kind="you"
          author="You"
          time="14:02"
          where={<WhereTag on="TUK-12" place="Board" />}
        >
          Why does refreshing a Google token fail with 401?
        </Message>
        <Activity>
          <ChatEvent
            icon={Brain}
            time="14:02"
            detail={
              <p className="text-small text-faint italic">The refresh call…</p>
            }
          >
            <span className="text-faint italic">Thought for 8s</span>
          </ChatEvent>
          <ChatEvent
            icon={ListChecks}
            defaultOpen
            detail={
              <PlanSteps
                steps={[
                  {text: 'Read the auth module', state: 'done'},
                  {text: 'Add the Google OAuth client', state: 'doing'},
                  {text: 'Wire the callback route', state: 'todo'},
                ]}
              />
            }
          >
            <span className="text-fg-soft">Plan</span>
            <span className="text-faint">1 of 3 done</span>
          </ChatEvent>
          <ChatEvent icon={FileText}>
            <Verb>Read</Verb>
            <Mono>libs/infra-auth/src/index.ts</Mono>
          </ChatEvent>
          <ChatEvent icon={Search}>
            <Verb>Searched</Verb>
            <Mono>refresh_token</Mono>
          </ChatEvent>
          <ChatEvent
            icon={Terminal}
            tone="text-failed"
            defaultOpen
            detail={
              <Output
                lines={[
                  {
                    text: '$ pnpm --filter @tukod/infra-auth test',
                    tone: 'muted',
                  },
                  {text: ' FAIL  src/google-client.test.ts', tone: 'failed'},
                  {text: '  ✓ builds the consent URL (3 ms)', tone: 'done'},
                ]}
              />
            }
          >
            <Verb>Ran</Verb>
            <Command>pnpm --filter @tukod/infra-auth test</Command>
            <Took>3.1s</Took>
          </ChatEvent>
        </Activity>
        <CallFold
          summary="Ran 1 command, used 3 tools · 41s"
          running={false}
          time="14:03"
        >
          <CallLine icon={Terminal} status="done" says="Added 3 test cases" />
          <CallLine
            icon={Terminal}
            status="done"
            says="Check the types"
            target="npx tsc --noEmit"
            detail={<CommandDetail command="npx tsc --noEmit" output="" />}
          />
        </CallFold>
        <Message kind="agent" author="Claude Code" time="14:03">
          The client never sends refresh_token, so Google answers 401. The body
          needs it:
          <CodeBlock
            language="ts"
            path="src/google-client.ts"
            code={
              "const body = new URLSearchParams({\n  grant_type: 'refresh_token',\n  refresh_token: token.refresh,\n});"
            }
            added={[2, 3]}
          />
        </Message>
        <Activity>
          <ChatEvent icon={ArrowRightLeft} time="14:04">
            <Verb>The board moved it</Verb>
            <Moved from="In progress" to="Review" />
          </ChatEvent>
          <ChatEvent icon={CircleHelp} tone="text-needs-you" time="14:04">
            <Verb>Claude Code asked</Verb>
            <span className="font-mono text-needs-you">Q2</span>
            <span className="truncate text-fg-soft">
              Which scopes do we ask for?
            </span>
          </ChatEvent>
          <ChatEvent
            icon={TriangleAlert}
            tone="text-needs-you"
            defaultOpen
            detail={
              <PermissionPrompt
                command="rm -rf node_modules/.vite"
                onAllow={() => {}}
                onReject={() => {}}
              />
            }
          >
            <span className="text-fg-soft">
              Claude Code asks to run a command
            </span>
          </ChatEvent>
          <ChatEvent icon={CircleCheck} tone="text-done">
            <span className="text-fg-soft">Done</span>
            <span className="text-faint">1m 12s · 4 tool calls</span>
          </ChatEvent>
          <ChatEvent icon={CircleX} tone="text-failed">
            <span className="text-failed">
              Turn failed: Claude Code needs you to log in
            </span>
          </ChatEvent>
        </Activity>
        <Message
          kind="other"
          author="Claude Code on W1"
          about="Auth settings screen"
          time="14:05"
        >
          The settings screen reads auth.provider. Keep that key.
        </Message>
        {status === 'working' && (
          <Thinking took="4s" thought="W3 is in Build with its own agent…" />
        )}
        {status === 'working' && (
          <QueuedMessage onSendNow={() => {}} onRemove={() => {}}>
            Then add the sign-out route
          </QueuedMessage>
        )}
      </ChatScroll>
      <Composer
        status={status}
        value={text}
        onValueChange={setText}
        onSend={() => {}}
        onStop={() => {}}
        placeholder="Message Claude Code…"
      />
    </div>
  );
}

const meta = {
  title: 'Chat/Conversation',
  component: Conversation,
  args: {status: 'working'},
  parameters: {layout: 'fullscreen'},
} satisfies Meta<typeof Conversation>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Working: Story = {};
export const Idle: Story = {args: {status: 'idle'}};
export const WaitingForYou: Story = {args: {status: 'waiting'}};

/** Under a work item's comments: the same composer, in a box; a comment stops the turn. */
export const CommentBox: Story = {
  render: function Render() {
    const [text, setText] = useState('');
    return (
      <div className="w-400 bg-app p-12">
        <Composer
          boxed
          interrupts
          status="working"
          value={text}
          onValueChange={setText}
          onSend={() => {}}
          onStop={() => {}}
          placeholder="Leave a comment for Claude Code…"
          workingHint="a comment stops its turn and goes next"
        />
      </div>
    );
  },
};
