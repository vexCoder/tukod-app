import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {type ChatStatus} from '../marks/Status';
import {Composer, type ComposerProps} from './Composer';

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

describe('Composer that interrupts', () => {
  const box = () => page.getByRole('textbox', {name: 'Message'});

  it('stops the turn and sends what is typed on Enter while the agent works', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(
      <Typed interrupts status="working" onSend={onSend} onStop={() => {}} />,
    );

    await expect
      .element(page.getByText('a message stops the turn and goes next'))
      .toBeVisible();
    await box().fill('Keep the provider');
    await expect
      .element(page.getByText('Enter stops the turn and sends it now'))
      .toBeVisible();
    expect(page.getByRole('button', {name: 'Queue'}).elements()).toEqual([]);
    await userEvent.keyboard('{Enter}');
    await box().fill('And the scopes');
    await page.getByRole('button', {name: 'Send now'}).click();

    expect(onSend.mock.calls).toEqual([
      ['Keep the provider', {now: true}],
      ['And the scopes', {now: true}],
    ]);
  });

  it('still sends on Enter while the agent is idle, and stops it with nothing typed', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    const onStop = vi.fn<() => void>();
    function Switching() {
      const [status, setStatus] = useState<ChatStatus>('idle');
      return (
        <>
          <button type="button" onClick={() => setStatus('working')}>
            Start
          </button>
          <Typed interrupts status={status} onSend={onSend} onStop={onStop} />
        </>
      );
    }
    await render(<Switching />);

    await expect
      .element(page.getByText('Enter to send · Shift+Enter for a new line'))
      .toBeVisible();
    await box().fill('Add a sign-out item');
    await userEvent.keyboard('{Enter}');
    await page.getByRole('button', {name: 'Start'}).click();
    await page.getByRole('button', {name: 'Stop'}).click();

    expect(onSend.mock.calls).toEqual([['Add a sign-out item', {now: false}]]);
    expect(onStop).toHaveBeenCalledOnce();
  });
});
