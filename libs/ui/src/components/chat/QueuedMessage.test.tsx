import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {Message} from './Message';
import {QueuedMessage} from './QueuedMessage';

describe('QueuedMessage', () => {
  it('says it is queued, fainter than a message the agent has', async () => {
    await render(
      <div>
        <Message kind="you" author="You">
          Sent
        </Message>
        <QueuedMessage onSendNow={() => {}} onRemove={() => {}}>
          Waiting
        </QueuedMessage>
      </div>,
    );

    const queued = page.getByRole('article', {name: 'You, queued'});
    await expect.element(queued.getByText('· queued')).toBeVisible();
    await expect.element(queued.getByText('Waiting')).toBeVisible();
    const colorOf = (text: string) =>
      styleOf(page.getByText(text, {exact: true}).element()).color;
    expect(colorOf('Waiting')).not.toBe(colorOf('Sent'));
  });

  it('says it waits for your answers when it is held for them', async () => {
    await render(
      <QueuedMessage held onSendNow={() => {}} onRemove={() => {}}>
        Waiting
      </QueuedMessage>,
    );

    const queued = page.getByRole('article', {name: 'You, queued'});
    await expect
      .element(queued.getByText('· waits for your answers'))
      .toBeVisible();
    await expect.element(queued.getByText('· queued')).not.toBeInTheDocument();
  });

  it('has only an icon to send it now, named by its tooltip', async () => {
    await render(
      <QueuedMessage onSendNow={() => {}} onRemove={() => {}}>
        Waiting
      </QueuedMessage>,
    );

    const sendNow = page.getByRole('button', {name: 'Send now'});
    expect(sendNow.element().textContent).toBe('');
    await expect.element(sendNow).toHaveAttribute('title', 'Send now');
    await expect
      .element(page.getByRole('button', {name: 'Remove from the queue'}))
      .toHaveAttribute('title', 'Remove from the queue');
  });

  it('sends it now, or removes it', async () => {
    const onSendNow = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <QueuedMessage onSendNow={onSendNow} onRemove={onRemove}>
        Waiting
      </QueuedMessage>,
    );

    await page.getByRole('button', {name: 'Send now'}).click();
    expect([onSendNow.mock.calls.length, onRemove.mock.calls.length]).toEqual([
      1, 0,
    ]);
    await page.getByRole('button', {name: 'Remove from the queue'}).click();
    expect([onSendNow.mock.calls.length, onRemove.mock.calls.length]).toEqual([
      1, 1,
    ]);
  });
});
