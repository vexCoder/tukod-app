import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {userEvent} from 'vite-plus/test/browser';
import {addSearchArea} from './areas';

const added: Array<() => void> = [];

/** An area with a box to type in, by name. */
function area(name: string, first = false) {
  const root = document.createElement('div');
  root.innerHTML = `<input aria-label="${name}">`;
  document.body.append(root);
  const open = vi.fn<() => void>();
  const remove = addSearchArea({root: () => root, first, open});
  added.push(remove);
  return {box: root.querySelector('input')!, open, remove};
}

const find = () => userEvent.keyboard('{Control>}f{/Control}');

afterEach(() => {
  for (const remove of added.splice(0)) remove();
  document.body.replaceChildren();
});

describe('addSearchArea', () => {
  it('searches the first one while neither was used', async () => {
    const chat = area('Chat');
    const ticket = area('Ticket', true);

    await find();

    expect(ticket.open).toHaveBeenCalledTimes(1);
    expect(chat.open).not.toHaveBeenCalled();
  });

  it('searches the one last clicked or typed in', async () => {
    const chat = area('Chat');
    const ticket = area('Ticket', true);

    await userEvent.click(chat.box);
    await find();
    expect(chat.open).toHaveBeenCalledTimes(1);
    ticket.box.focus();
    await userEvent.keyboard('a');
    await find();

    expect(ticket.open).toHaveBeenCalledTimes(1);
    expect(chat.open).toHaveBeenCalledTimes(1);
  });

  it('forgets one that is gone', async () => {
    const chat = area('Chat');
    const ticket = area('Ticket', true);
    await userEvent.click(chat.box);

    chat.remove();
    await find();

    expect(ticket.open).toHaveBeenCalledTimes(1);
    expect(chat.open).not.toHaveBeenCalled();
  });
});
