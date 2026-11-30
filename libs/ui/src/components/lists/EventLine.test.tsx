import {CircleX, Terminal, TriangleAlert} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, sameColor, styleOf} from '../../test-utils';
import {EventLine} from './EventLine';

const FAILED = '#e5534b';

const NEEDS_YOU = '#e5734f';

const FAINT = '#5a5b61';

describe('EventLine', () => {
  it('shows a failure in red, whose first', async () => {
    await render(
      <EventLine tone="failed" icon={CircleX} of="W1">
        Check failed · pnpm lint, exit 1
      </EventLine>,
    );

    expect(styleOf(page.getByText('W1').element()).color).toBe(rgb(FAILED));
    const text = page.getByText('Check failed · pnpm lint, exit 1').element();
    expect(sameColor(styleOf(text).color, `${FAILED}cc`)).toBe(true);
  });

  it('shows what needs you in orange, a command in mono', async () => {
    await render(
      <EventLine
        tone="needs-you"
        icon={TriangleAlert}
        of="W2"
        code="pnpm db:migrate"
      >
        Asks to run
      </EventLine>,
    );

    const command = page.getByText('pnpm db:migrate').element();
    expect(styleOf(command).color).toBe(rgb(NEEDS_YOU));
    expect(styleOf(command).fontFamily).toContain('Iosevka');
  });

  it('shows what an agent is doing in faint italics', async () => {
    await render(
      <EventLine tone="working" of="W3">
        Ran pnpm test
      </EventLine>,
    );

    const text = styleOf(page.getByText('Ran pnpm test').element());
    expect(text.color).toBe(rgb(FAINT));
    expect(text.fontStyle).toBe('italic');
  });
});

describe('a working event line', () => {
  it('shimmers while its agent works, and only then', async () => {
    await render(
      <div>
        <EventLine tone="working" of="W1">
          Ran pnpm test
        </EventLine>
        <EventLine tone="quiet" of="W2">
          Finished
        </EventLine>
      </div>,
    );

    await expect
      .poll(
        () =>
          styleOf(page.getByText('Ran pnpm test').element()).backgroundImage,
      )
      .toContain('gradient');
    expect(styleOf(page.getByText('Finished').element()).backgroundImage).toBe(
      'none',
    );
  });
});

describe('EventLine', () => {
  it('rolls a new event in over the old one', async () => {
    function Rolling() {
      const [failed, setFailed] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setFailed(true)}>
            Fail
          </button>
          {failed ? (
            <EventLine tone="failed" icon={CircleX} of="W1">
              Check failed
            </EventLine>
          ) : (
            <EventLine tone="working" icon={Terminal} of="W1">
              Ran pnpm test
            </EventLine>
          )}
        </div>
      );
    }
    await render(<Rolling />);

    await page.getByRole('button', {name: 'Fail'}).click();

    // Just after, the old one is still on its way out, above the new.
    expect(page.getByText('Ran pnpm test').elements()).toHaveLength(1);
    await expect.element(page.getByText('Check failed')).toBeVisible();
    await expect
      .element(page.getByText('Ran pnpm test'))
      .not.toBeInTheDocument();
  });
});
