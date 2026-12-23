import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../test-layout';
import GlidePill from './GlidePill';

const row = (name: string) => page.getByRole('menuitem', {name});
const pill = () => document.querySelector<HTMLElement>('[data-pill]')!;
/** Where the highlight lies: its top and height. */
const lit = () => [box(pill()).top, box(pill()).height].map(Math.round);
const at = (name: string) =>
  [box(row(name).element()).top, box(row(name).element()).height].map(
    Math.round,
  );

beforeEach(async () => {
  await render(
    <div
      role="menu"
      style={{
        position: 'relative',
        isolation: 'isolate',
        padding: 4,
        border: '1px solid',
      }}
    >
      <GlidePill rows='[role="menuitem"]' />
      <button role="menuitem">Default</button>
      <p>A head</p>
      <div
        data-testid="list"
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: 50,
          overflowY: 'auto',
        }}
      >
        {['Opus', 'Sonnet', 'Haiku'].map(name => (
          <button
            key={name}
            role="menuitem"
            style={{height: 28, flexShrink: 0}}
          >
            {name}
          </button>
        ))}
      </div>
    </div>,
  );
});

describe('GlidePill', () => {
  it('shows nothing until a row is pointed at, then goes to it and on to the next', async () => {
    expect(pill().style.opacity).toBe('0');

    await userEvent.hover(row('Default'));
    await expect.poll(lit).toEqual(at('Default'));
    expect(pill().style.opacity).toBe('1');

    await userEvent.hover(row('Opus'));
    await expect.poll(lit).toEqual(at('Opus'));
  });

  it('goes to the row that takes the focus, as with the arrow keys', async () => {
    (row('Opus').element() as HTMLElement).focus();

    await expect.poll(lit).toEqual(at('Opus'));
  });

  it('follows its row as the list scrolls, lighting only what shows of it', async () => {
    (row('Opus').element() as HTMLElement).focus();
    await expect.poll(lit).toEqual(at('Opus'));

    const list = page.getByTestId('list').element();
    list.scrollTop = 10;

    await expect.poll(lit).toEqual([Math.round(box(list).top), 18]);
  });
});
