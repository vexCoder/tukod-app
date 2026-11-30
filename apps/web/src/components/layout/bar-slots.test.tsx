import {Component, type ReactNode, useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {BarCellsSlot, BarSlots, BarStartSlot, ScreenBar} from './bar-slots';

/** A frame's bar, with its start and its cells, over the screen given. */
function Frame({children}: {children: ReactNode}) {
  return (
    <BarSlots>
      <header aria-label="Bar">
        <div data-testid="start">
          <BarStartSlot />
        </div>
        <div data-testid="cells">
          <BarCellsSlot />
        </div>
      </header>
      <main>{children}</main>
    </BarSlots>
  );
}

const start = () => page.getByTestId('start');
const cells = () => page.getByTestId('cells');

describe('ScreenBar', () => {
  it('puts what is at its start in the bar’s start, and its cells in the bar’s cells', async () => {
    await render(
      <Frame>
        <ScreenBar cells={<button type="button">New task</button>}>
          <h1>Tasks</h1>
        </ScreenBar>
        <p>The list</p>
      </Frame>,
    );

    await expect.element(start()).toHaveTextContent('Tasks');
    await expect.element(cells()).toHaveTextContent('New task');
    await expect.element(page.getByRole('main')).toHaveTextContent('The list');
  });

  it('puts nothing in a slot it is given nothing for', async () => {
    await render(
      <Frame>
        <ScreenBar>
          <h1>Settings</h1>
        </ScreenBar>
      </Frame>,
    );

    await expect.element(start()).toHaveTextContent('Settings');
    expect(cells().element().querySelector('div')!.childNodes).toHaveLength(0);
  });

  it('leaves the bar’s start empty when given only cells', async () => {
    await render(
      <Frame>
        <ScreenBar cells={<button type="button">Start</button>} />
      </Frame>,
    );

    await expect.element(cells()).toHaveTextContent('Start');
    expect(start().element().querySelector('div')!.childNodes).toHaveLength(0);
  });

  it('keeps what it put there current with the screen’s state', async () => {
    function Screen() {
      const [count, setCount] = useState(0);
      return (
        <ScreenBar
          cells={
            <button type="button" onClick={() => setCount(n => n + 1)}>
              Add
            </button>
          }
        >
          <h1>{`Facts ${count}`}</h1>
        </ScreenBar>
      );
    }
    await render(
      <Frame>
        <Screen />
      </Frame>,
    );

    await page.getByRole('button', {name: 'Add'}).click();
    await page.getByRole('button', {name: 'Add'}).click();

    await expect.element(start()).toHaveTextContent('Facts 2');
  });

  it('takes what it put there away when the screen goes', async () => {
    function Switch() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown(false)}>
            Leave
          </button>
          {shown && (
            <ScreenBar cells={<span>Start</span>}>
              <h1>Board</h1>
            </ScreenBar>
          )}
        </>
      );
    }
    await render(
      <Frame>
        <Switch />
      </Frame>,
    );
    await expect.element(start()).toHaveTextContent('Board');

    await page.getByRole('button', {name: 'Leave'}).click();

    await expect.element(start()).toHaveTextContent('');
    await expect.element(cells()).toHaveTextContent('');
  });

  it('is only inside the app’s frame', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await render(
        <Caught>
          <ScreenBar>
            <h1>Lost</h1>
          </ScreenBar>
        </Caught>,
      );

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('<ScreenBar> is only inside the app frame.');
      await expect
        .element(page.getByRole('heading', {name: 'Lost'}))
        .not.toBeInTheDocument();
    } finally {
      quiet.mockRestore();
    }
  });
});

/** Shows what its children threw, as an alert. */
class Caught extends Component<{children: ReactNode}, {error: Error | null}> {
  override state = {error: null as Error | null};

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  override render() {
    return this.state.error ? (
      <p role="alert">{this.state.error.message}</p>
    ) : (
      this.props.children
    );
  }
}
