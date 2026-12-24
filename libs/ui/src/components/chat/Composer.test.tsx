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

    // By the keyboard too.
    await box().click();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => onSend.mock.calls.length).toBe(2);
    await expect.element(box()).toBeEnabled();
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

    await expect.element(page.getByText('waiting on you')).toBeVisible();
    await expect
      .element(page.getByText('answer above, or stop the turn'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Stop'}).click();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it('shows the files pasted in, and drops a file', async () => {
    const onRemoveFile = vi.fn<(id: string) => void>();
    await render(
      <Typed
        status={'working' as ChatStatus}
        onSend={() => {}}
        onStop={() => {}}
        files={[{id: 'f1', name: 'callback.log', size: '18 KB', kind: 'log'}]}
        onRemoveFile={onRemoveFile}
      />,
    );

    await expect.element(page.getByText('18 KB · log')).toBeVisible();
    await page.getByRole('button', {name: 'Remove callback.log'}).click();
    expect(onRemoveFile).toHaveBeenCalledWith('f1');
  });

  it('takes files of any kind pasted in, dropped on it, or picked with its paperclip', async () => {
    const onAddFiles = vi.fn<(files: File[]) => void>();
    await render(
      <Typed
        status="idle"
        onSend={() => {}}
        onStop={() => {}}
        onAddFiles={onAddFiles}
      />,
    );
    const shot = new File(['png'], 'shot.png', {type: 'image/png'});
    const notes = new File(['hi'], 'notes.txt', {type: 'text/plain'});
    const holding = (...files: File[]) => {
      const data = new DataTransfer();
      for (const file of files) data.items.add(file);
      return data;
    };

    box()
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: holding(shot, notes),
          bubbles: true,
          cancelable: true,
        }),
      );
    box()
      .element()
      .dispatchEvent(
        new DragEvent('drop', {
          dataTransfer: holding(notes, shot),
          bubbles: true,
          cancelable: true,
        }),
      );
    await userEvent.upload(page.getByLabelText('Files to add'), notes);

    expect(onAddFiles.mock.calls).toEqual([
      [[shot, notes]],
      [[notes, shot]],
      [[notes]],
    ]);
    await expect
      .element(page.getByRole('button', {name: 'Add files'}))
      .toBeVisible();
  });

  it('sends files with nothing typed, and has no paperclip without a way to add them', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    const {rerender} = await render(
      <Typed
        status="idle"
        onSend={onSend}
        onStop={() => {}}
        onAddFiles={() => {}}
        files={[{id: 'p1', name: 'shot.png', size: '3 KB', kind: 'png'}]}
      />,
    );

    await page.getByRole('button', {name: 'Send'}).click();
    expect(onSend).toHaveBeenCalledWith('', {now: false});

    await rerender(<Typed status="idle" onSend={onSend} onStop={() => {}} />);
    await expect
      .element(page.getByRole('button', {name: 'Add files'}))
      .not.toBeInTheDocument();
  });

  it('sits in a box of its own on a task, with no avatar beside it', async () => {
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

    await expect
      .element(page.getByText('a comment stops its turn and goes next'))
      .toBeVisible();
    await expect
      .element(box())
      .toHaveAttribute('placeholder', 'Leave a comment for Claude Code…');
    expect(page.getByRole('img', {name: 'You'}).elements()).toEqual([]);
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

  it('only sends when the turn is stopped elsewhere, and says who it interrupts, typed or not', async () => {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(
      <Typed
        interrupts
        status="working"
        workingHint="Enter interrupts Build and sends it"
        onSend={onSend}
      />,
    );
    const hint = page.getByText('Enter interrupts Build and sends it');

    await expect.element(hint).toBeVisible();
    expect(page.getByRole('button', {name: 'Stop'}).elements()).toEqual([]);
    await expect
      .element(page.getByRole('button', {name: 'Send'}))
      .toBeDisabled();
    await box().fill('Use the other key');
    await expect.element(hint).toBeVisible();
    await userEvent.keyboard('{Enter}');

    expect(onSend.mock.calls).toEqual([['Use the other key', {now: true}]]);
  });
});

describe('Composer that can name agents', () => {
  const box = () => page.getByRole('textbox', {name: 'Message'});
  const deck = () => page.getByRole('listbox', {name: 'Agents to ask'});
  const names = () =>
    deck()
      .getByRole('option')
      .elements()
      .map(e => e.textContent);
  const lit = () =>
    deck().getByRole('option', {selected: true}).element().textContent;
  const MENTIONS = [
    {id: 'a', name: 'Build', note: 'Running'},
    {id: 'b', name: 'Reviewer'},
    {id: 'c', name: 'Build lead'},
  ];

  async function show() {
    const onSend = vi.fn<(text: string, options: {now: boolean}) => void>();
    await render(
      <div style={{paddingTop: 220}}>
        <Typed status="idle" onSend={onSend} mentions={MENTIONS} />
      </div>,
    );
    await box().click();
    return onSend;
  }

  it('lists them once an @ is typed, those that go with it as more is', async () => {
    await show();
    await userEvent.keyboard('ask ');
    await expect.element(deck()).not.toBeInTheDocument();

    await userEvent.keyboard('@');
    await expect
      .poll(names)
      .toEqual(['BuildRunning', 'Reviewer', 'Build lead']);

    await userEvent.keyboard('bu');
    await expect.poll(names).toEqual(['BuildRunning', 'Build lead']);
    await userEvent.keyboard('x');
    await expect.element(deck()).not.toBeInTheDocument();
  });

  it('puts the lit one in with Enter, without sending, and goes on typing after it', async () => {
    const onSend = await show();
    await userEvent.keyboard('@');
    await expect.poll(lit).toBe('BuildRunning');
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(lit).toBe('Reviewer');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    // Past the first, it goes round to the last.
    await expect.poll(lit).toBe('Build lead');
    await expect
      .element(box())
      .toHaveAttribute(
        'aria-activedescendant',
        deck().getByRole('option', {selected: true}).element().id,
      );
    await userEvent.keyboard('{Enter}');

    await expect.element(box()).toHaveValue('@Build lead ');
    await expect.element(deck()).not.toBeInTheDocument();
    expect(onSend).not.toHaveBeenCalled();

    await userEvent.keyboard('go on{Enter}');
    expect(onSend).toHaveBeenCalledExactlyOnceWith('@Build lead go on', {
      now: false,
    });
  });

  it('is through once a name is picked, though a longer one starts with it', async () => {
    const onSend = await show();
    await userEvent.keyboard('@bu');
    await expect.poll(lit).toBe('BuildRunning');
    await userEvent.keyboard('{Enter}');
    await expect.element(box()).toHaveValue('@Build ');
    await expect.element(deck()).not.toBeInTheDocument();

    await userEvent.keyboard('{Enter}');

    expect(onSend).toHaveBeenCalledExactlyOnceWith('@Build', {now: false});
  });

  it('names one in the middle of what is typed, the caret right after it', async () => {
    await show();
    await userEvent.keyboard('ask  please');
    await userEvent.keyboard('{ArrowLeft>7/}@re');
    await deck().getByRole('option', {name: 'Reviewer'}).click();

    await expect.element(box()).toHaveValue('ask @Reviewer please');
    await userEvent.keyboard('to ');
    await expect.element(box()).toHaveValue('ask @Reviewer to please');
  });

  it('closes the list with Esc, leaving what is typed, until the next @', async () => {
    const onSend = await show();
    await userEvent.keyboard('@bu');
    await expect.element(deck()).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(deck()).not.toBeInTheDocument();
    await userEvent.keyboard('i');
    await expect.element(deck()).not.toBeInTheDocument();
    await expect.element(box()).toHaveValue('@bui');

    await userEvent.keyboard(' @');
    await expect.element(deck()).toBeVisible();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends on Enter once a name is typed whole', async () => {
    const onSend = await show();
    await userEvent.keyboard('@Reviewer{Enter}');

    expect(onSend).toHaveBeenCalledExactlyOnceWith('@Reviewer', {now: false});
  });
});
