import {FileText, Terminal} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import type {ChatStatus} from '../marks/Status';
import {WhereTag} from '../marks/WhereTag';
import {
  Activity,
  ChatEvent,
  Mono,
  Output,
  PermissionPrompt,
  PlanSteps,
  Thinking,
  Verb,
} from './ChatEvent';
import {ChatScroll} from './ChatScroll';
import {CodeBlock} from './CodeBlock';
import {Composer, type ComposerProps} from './Composer';
import {Message} from './Message';

const YOU = '#17181b';
const PURPLE = '#a784e0';
const DONE = '#4cb782';
const FAILED = '#e5534b';

describe('Message', () => {
  it('boxes yours, on the right, with where you were', async () => {
    await render(
      <Message
        kind="you"
        author="You"
        time="14:02"
        where={<WhereTag on="TUK-12" place="Board" />}
      >
        Why does refreshing a Google token fail with 401?
      </Message>,
    );

    const message = page.getByRole('article', {name: 'You at 14:02'});
    await expect.element(message.getByText('on TUK-12 · Board')).toBeVisible();
    expect(styleOf(message.element()).flexDirection).toBe('row-reverse');
    const box = message
      .getByText('Why does refreshing a Google token fail with 401?')
      .element().parentElement;
    expect(styleOf(box as Element).backgroundColor).toBe(rgb(YOU));
    expect(
      styleOf(
        page
          .getByText('Why does refreshing a Google token fail with 401?')
          .element(),
      ).fontSize,
    ).toBe('14px');
  });

  it('leaves an agent’s open, another agent’s name in purple', async () => {
    await render(
      <div>
        <Message kind="agent" author="Claude Code" time="14:04">
          T1 and T2 pass.
        </Message>
        <Message kind="other" author="Claude Code on W1" about="Auth settings">
          Keep that key.
        </Message>
      </div>,
    );

    const agent = page.getByRole('article', {name: 'Claude Code at 14:04'});
    expect(styleOf(agent.element()).flexDirection).toBe('row');
    const box = agent.getByText('T1 and T2 pass.').element().parentElement;
    expect(styleOf(box as Element).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    const other = page.getByText('Claude Code on W1', {exact: true}).element();
    expect(styleOf(other).color).toBe(rgb(PURPLE));
    await expect.element(page.getByText('Auth settings')).toBeVisible();
  });
});

describe('CodeBlock', () => {
  it('shows its language, file and lines, the added ones green, and copies them', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    await render(
      <CodeBlock
        language="ts"
        path="src/google-client.ts"
        code={"const body = {\n  grant_type: 'refresh_token',\n};"}
        added={[2]}
      />,
    );

    await expect.element(page.getByText('src/google-client.ts')).toBeVisible();
    const added = page.getByText("grant_type: 'refresh_token',").element();
    expect(styleOf(added).color).toBe(rgb(DONE));
    await page.getByRole('button', {name: 'Copy code'}).click();

    expect(writeText).toHaveBeenCalledWith(
      "const body = {\n  grant_type: 'refresh_token',\n};",
    );
    await expect
      .element(page.getByRole('button', {name: 'Copied'}))
      .toBeVisible();
    writeText.mockRestore();
  });
});

describe('ChatEvent', () => {
  it('says what happened in a line, with its time', async () => {
    await render(
      <Activity>
        <ChatEvent icon={FileText} time="14:02">
          <Verb>Read</Verb>
          <Mono>src/index.ts</Mono>
        </ChatEvent>
      </Activity>,
    );

    await expect
      .element(page.getByText('Readsrc/index.ts14:02'))
      .toBeInTheDocument();
  });

  it('opens what it printed from its line', async () => {
    await render(
      <ChatEvent
        icon={Terminal}
        tone="text-failed"
        time="14:19"
        detail={
          <Output
            lines={[
              {text: '$ pnpm lint', tone: 'muted'},
              {text: 'error  Unexpected console statement', tone: 'failed'},
            ]}
          />
        }
      >
        <Verb>Ran</Verb>
        <Mono>pnpm lint</Mono>
      </ChatEvent>,
    );
    const line = page.getByRole('button', {name: 'Ran pnpm lint'});

    await expect.element(line).toHaveAttribute('aria-expanded', 'false');
    await line.click();

    const error = page.getByText('error  Unexpected console statement');
    await expect.element(error).toBeVisible();
    expect(styleOf(error.element()).color).toBe(rgb(FAILED));
  });

  it('shows the plan’s steps, done, doing and to do', async () => {
    await render(
      <PlanSteps
        steps={[
          {text: 'Read the auth module', state: 'done'},
          {text: 'Add the Google OAuth client', state: 'doing'},
          {text: 'Run the tests', state: 'todo'},
        ]}
      />,
    );

    expect(
      page
        .getByRole('listitem')
        .elements()
        .map(s => [s.textContent, s.getAttribute('data-state')]),
    ).toEqual([
      ['Read the auth module', 'done'],
      ['Add the Google OAuth client', 'doing'],
      ['Run the tests', 'todo'],
    ]);
    const doing = page.getByText('Add the Google OAuth client').element();
    expect(styleOf(doing.querySelector('svg') as Element).animationName).toBe(
      'spin',
    );
  });

  it('shows the agent thinking, and what it thinks', async () => {
    await render(
      <Thinking took="4s" thought="W3 is in Build with its own agent." />,
    );

    await expect.element(page.getByText('Thinking…')).toBeVisible();
    await expect.element(page.getByText('4s')).toBeVisible();
    await expect
      .element(page.getByText('W3 is in Build with its own agent.'))
      .toBeVisible();
  });

  it('asks before the agent runs something, and answers', async () => {
    const onAllow = vi.fn<() => void>();
    const onReject = vi.fn<() => void>();
    await render(
      <PermissionPrompt
        command="rm -rf node_modules/.vite"
        onAllow={onAllow}
        onReject={onReject}
      />,
    );

    await expect
      .element(page.getByText('rm -rf node_modules/.vite'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Allow'}).click();
    await page.getByRole('button', {name: 'Reject'}).click();

    expect(onAllow).toHaveBeenCalledOnce();
    expect(onReject).toHaveBeenCalledOnce();
  });
});

/** A composer that keeps what is typed. */
function Typed(
  props: Omit<ComposerProps, 'value' | 'onValueChange'> & {start?: string},
) {
  const {start = '', ...rest} = props;
  const [value, setValue] = useState(start);
  return <Composer {...rest} value={value} onValueChange={setValue} />;
}

describe('Composer', () => {
  const box = () => page.getByRole('textbox', {name: 'Message'});

  it('sends on Enter once something is typed, then empties', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(<Typed status="idle" onSend={onSend} onStop={() => {}} />);

    await expect
      .element(page.getByRole('button', {name: 'Send'}))
      .toBeDisabled();
    await expect
      .element(page.getByText('Enter to send · Shift+Enter for a new line'))
      .toBeVisible();
    await box().fill('Add a sign-out item');
    await userEvent.keyboard('{Enter}');

    expect(onSend).toHaveBeenCalledWith('Add a sign-out item', {now: false});
    await expect.element(box()).toHaveValue('');
  });

  it('takes a new line on Shift+Enter instead of sending', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(<Typed status="idle" onSend={onSend} onStop={() => {}} />);

    await box().click();
    await userEvent.keyboard('one{Shift>}{Enter}{/Shift}two');

    await expect.element(box()).toHaveValue('one\ntwo');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('keeps what is typed when sending fails', async () => {
    const onSend = vi.fn<() => Promise<void>>(() =>
      Promise.reject(new Error('busy')),
    );
    await render(
      <Typed status="idle" onSend={onSend} onStop={() => {}} start="Hello" />,
    );

    await page.getByRole('button', {name: 'Send'}).click();

    expect(onSend).toHaveBeenCalledOnce();
    await expect.element(box()).toHaveValue('Hello');
  });

  it('stops the turn while the agent works and nothing is typed', async () => {
    const onStop = vi.fn<() => void>();
    await render(<Typed status="working" onSend={() => {}} onStop={onStop} />);

    await expect.element(page.getByText('type to queue')).toBeVisible();
    await page.getByRole('button', {name: 'Stop'}).click();

    expect(onStop).toHaveBeenCalledOnce();
  });

  it('queues what is typed while the agent works, or sends it now on Ctrl+Enter', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(<Typed status="working" onSend={onSend} onStop={() => {}} />);

    await box().fill('Then add the sign-out route.');
    await expect
      .element(page.getByText('sends after this turn · Ctrl+Enter sends now'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Queue'}).click();
    await box().fill('Stop and do this');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    expect(onSend.mock.calls).toEqual([
      ['Then add the sign-out route.', {now: false}],
      ['Stop and do this', {now: true}],
    ]);
  });

  it('says to answer above while the agent waits for you', async () => {
    const onStop = vi.fn<() => void>();
    await render(<Typed status="waiting" onSend={() => {}} onStop={onStop} />);

    await expect.element(page.getByText('waiting for you')).toBeVisible();
    await expect
      .element(page.getByText('answer above, or stop the turn'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Stop'}).click();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('shows what is queued, the files pasted in, and drops a file', async () => {
    const onRemoveFile = vi.fn<(id: string) => void>();
    await render(
      <Typed
        status={'working' as ChatStatus}
        onSend={() => {}}
        onStop={() => {}}
        queued={['Then add the sign-out route', 'And the tests']}
        files={[{id: 'f1', name: 'callback.log', size: '18 KB', kind: 'log'}]}
        onRemoveFile={onRemoveFile}
      />,
    );

    await expect
      .element(page.getByText('Then add the sign-out route'))
      .toBeVisible();
    await expect.element(page.getByText('+1')).toBeVisible();
    await expect.element(page.getByText('18 KB · log')).toBeVisible();
    await page.getByRole('button', {name: 'Remove callback.log'}).click();
    expect(onRemoveFile).toHaveBeenCalledWith('f1');
  });

  it('sits in a box with your avatar under a work item', async () => {
    await render(
      <Typed
        status="working"
        boxed
        workingHint="a comment stops its turn and goes next"
        placeholder="Leave a comment for Claude Code…"
        onSend={() => {}}
        onStop={() => {}}
      />,
    );

    await expect.element(page.getByRole('img', {name: 'You'})).toBeVisible();
    await expect
      .element(page.getByText('a comment stops its turn and goes next'))
      .toBeVisible();
    await expect
      .element(box())
      .toHaveAttribute('placeholder', 'Leave a comment for Claude Code…');
  });
});

describe('ChatScroll', () => {
  function Growing() {
    const [count, setCount] = useState(30);
    return (
      <div className="flex h-300 flex-col">
        <button type="button" onClick={() => setCount(count + 10)}>
          More
        </button>
        <ChatScroll label="Chat 3">
          {Array.from({length: count}, (_, at) => (
            <p key={at} className="h-20">
              Line {at + 1}
            </p>
          ))}
        </ChatScroll>
      </div>
    );
  }
  const log = () => page.getByRole('log', {name: 'Chat 3'}).element();
  const atBottom = () => {
    const el = log();
    return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
  };

  it('starts at the newest and follows new ones while at the bottom', async () => {
    await render(<Growing />);

    await expect.poll(atBottom).toBe(true);
    await page.getByRole('button', {name: 'More'}).click();
    await expect.poll(atBottom).toBe(true);
    expect(page.getByRole('button', {name: 'Latest'}).elements()).toEqual([]);
  });

  it('stays put when scrolled up, and goes back to the latest', async () => {
    await render(<Growing />);
    await expect.poll(atBottom).toBe(true);

    log().scrollTop = 0;
    log().dispatchEvent(new Event('scroll'));
    const latest = page.getByRole('button', {name: 'Latest'});
    await expect.element(latest).toBeVisible();
    await page.getByRole('button', {name: 'More'}).click();
    expect(log().scrollTop).toBe(0);
    await latest.click();

    await expect.poll(atBottom).toBe(true);
  });
});
