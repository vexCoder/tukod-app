import {Bot} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {type ColumnColor} from '../marks/ColumnMark';
import {
  CanvasActions,
  ColorSwatches,
  ColumnCard,
  Inspector,
  InspectorField,
  PromptField,
  WayOut,
  ZoomBar,
} from './Workflow';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

const AMBER = '#e4b64b';

const FAILED = '#e5534b';

describe('ColumnCard', () => {
  it('shows its colour, name and who works it, the accent once picked', async () => {
    await render(
      <div>
        <ColumnCard name="In progress" color="amber" worker="agent" picked />
        <ColumnCard name="Todo" color="gray" worker="you" />
      </div>,
    );

    const picked = page.getByLabelText('In progress', {exact: true});
    expect(styleOf(picked.element()).borderTopColor).toBe(rgb(ACCENT));
    await expect
      .element(picked.getByRole('img', {name: 'An agent works it'}))
      .toBeVisible();
    const todo = page.getByLabelText('Todo', {exact: true});
    expect(styleOf(todo.element()).borderTopColor).toBe('rgba(0, 0, 0, 0)');
    await expect
      .element(todo.getByRole('img', {name: 'You work it'}))
      .toBeVisible();
  });
});

describe('CanvasActions', () => {
  it('adds a column, and renames or removes the workflow, each only when it can', async () => {
    const onAddColumn = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <CanvasActions onAddColumn={onAddColumn} onRemove={onRemove} />,
    );
    const bar = page.getByRole('toolbar', {name: 'Workflow'});

    await bar.getByRole('button', {name: 'Column'}).click();
    await bar.getByRole('button', {name: 'Remove'}).click();

    expect(onAddColumn).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
    await expect
      .element(bar.getByRole('button', {name: 'Rename'}))
      .toHaveAttribute('aria-disabled', 'true');
  });

  it('saves a task’s board as a workflow, in place of rename and remove', async () => {
    const onSaveAs = vi.fn<() => void>();
    await render(
      <CanvasActions board onAddColumn={() => {}} onSaveAs={onSaveAs} />,
    );
    const bar = page.getByRole('toolbar', {name: 'Workflow'});

    await bar.getByRole('button', {name: 'Save as workflow'}).click();

    expect(onSaveAs).toHaveBeenCalledOnce();
    expect(
      bar
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Column', 'Save as workflow']);
    expect(
      bar
        .getByRole('button', {name: 'Save as workflow'})
        .element()
        .querySelector('svg')
        ?.classList.contains('lucide-copy'),
    ).toBe(true);
  });
});

describe('ZoomBar', () => {
  it('shows how far in the canvas is, in whole percent, and zooms out, in and to fit', async () => {
    const onZoomOut = vi.fn<() => void>();
    const onZoomIn = vi.fn<() => void>();
    const onFit = vi.fn<() => void>();
    await render(
      <ZoomBar
        zoom={0.666}
        onZoomOut={onZoomOut}
        onZoomIn={onZoomIn}
        onFit={onFit}
      />,
    );
    const bar = page.getByRole('toolbar', {name: 'Zoom'});

    await expect.element(bar).toHaveTextContent('67%');
    await bar.getByRole('button', {name: 'Zoom out'}).click();
    await bar.getByRole('button', {name: 'Zoom in'}).click();
    await bar.getByRole('button', {name: 'Fit'}).click();

    expect([onZoomOut, onZoomIn, onFit].map(f => f.mock.calls.length)).toEqual([
      1, 1, 1,
    ]);
    expect(styleOf(page.getByText('67%').element()).fontFamily).toContain(
      'Iosevka',
    );
  });
});

describe('ColorSwatches', () => {
  it('picks a colour from the ten, ringing the picked one and naming it', async () => {
    const onChange = vi.fn<(color: ColumnColor) => void>();
    function Kept() {
      const [color, setColor] = useState<ColumnColor>('amber');
      return (
        <ColorSwatches
          value={color}
          onValueChange={next => {
            setColor(next);
            onChange(next);
          }}
        />
      );
    }
    await render(<Kept />);
    const group = page.getByRole('radiogroup', {name: 'Colour'});

    expect(group.getByRole('radio').elements()).toHaveLength(10);
    const amber = group.getByRole('radio', {name: 'amber'});
    await expect.element(amber).toBeChecked();
    const swatch = amber.element().firstElementChild as Element;
    expect(styleOf(swatch).backgroundColor).toBe(rgb(AMBER));
    expect(styleOf(swatch).width).toBe('16px');
    await group.getByRole('radio', {name: 'teal'}).click();

    expect(onChange).toHaveBeenCalledWith('teal');
    await expect.element(page.getByText('teal', {exact: true})).toBeVisible();
  });
});

describe('Inspector', () => {
  it('shows what is picked, field by field, and removes it', async () => {
    const onRemove = vi.fn<() => void>();
    const onCommit = vi.fn<(value: string) => void>();
    function Prompt() {
      const [value, setValue] = useState('Do this work item.');
      return (
        <PromptField
          label="Prompt"
          value={value}
          onValueChange={setValue}
          onCommit={onCommit}
          hint="Sent to Claude Code each time a work item comes in"
        />
      );
    }
    await render(
      <Inspector title="In progress" onRemove={onRemove}>
        <InspectorField label="Ways out">
          <WayOut
            icon={Bot}
            name="Finish"
            to="Review"
            hint="when Claude Code finishes, after 1 check"
          />
        </InspectorField>
        <Prompt />
      </Inspector>,
    );
    const inspector = page.getByRole('complementary', {name: 'In progress'});

    await expect
      .element(inspector.getByRole('region', {name: 'Ways out'}))
      .toHaveTextContent(
        'Ways outFinishReviewwhen Claude Code finishes, after 1 check',
      );
    const prompt = inspector.getByRole('textbox', {name: 'Prompt'});
    await expect
      .element(prompt)
      .toHaveAccessibleDescription(
        'Sent to Claude Code each time a work item comes in',
      );
    await prompt.fill('Fix it.');
    await inspector.getByRole('button', {name: 'Remove In progress'}).click();

    expect(onCommit).toHaveBeenCalledWith('Fix it.');
    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe('Inspector’s title', () => {
  /** An inspector renamed as a backend would: the name saved, trimmed. */
  function Renaming({
    onRename,
    error,
    autoFocusTitle,
  }: {
    onRename: (name: string) => unknown;
    error?: string | null;
    autoFocusTitle?: boolean;
  }) {
    const [name, setName] = useState('Review');
    return (
      <Inspector
        title={name}
        onRename={async next => {
          try {
            await onRename(next);
            setName(next.trim());
          } catch {
            // Refused: the name stays, and `error` says why.
          }
        }}
        renameError={error}
        autoFocusTitle={autoFocusTitle}
      >
        <p>Its fields</p>
      </Inspector>
    );
  }
  const title = () => page.getByRole('textbox', {name: 'Name'});

  it('renames it from its title typed in place, on Enter, showing it trimmed', async () => {
    const onRename = vi.fn<(name: string) => void>();
    await render(<Renaming onRename={onRename} />);

    await expect.element(title()).toHaveValue('Review');
    expect(styleOf(title().element()).fontSize).toBe('16px');
    await title().fill('  Code review ');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onRename.mock.calls).toEqual([['  Code review ']]);
    await expect.element(title()).toHaveValue('Code review');
    await expect
      .element(page.getByRole('complementary', {name: 'Code review'}))
      .toBeVisible();
  });

  it('renames it when you leave the title', async () => {
    const onRename = vi.fn<(name: string) => void>();
    await render(<Renaming onRename={onRename} />);

    await title().fill('Code review');
    await userEvent.tab();

    await expect.poll(() => onRename.mock.calls).toEqual([['Code review']]);
  });

  it('renames nothing when the name is the same but for spaces', async () => {
    const onRename = vi.fn<(name: string) => void>();
    await render(<Renaming onRename={onRename} />);

    await title().fill(' Review ');
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();

    expect(onRename).not.toHaveBeenCalled();
  });

  it('shows why a name was refused in red under it, keeping what was typed', async () => {
    await render(
      <Renaming
        onRename={() => Promise.reject(new Error('A column needs a name.'))}
        error="A column needs a name."
      />,
    );

    await title().fill(' ');
    await userEvent.keyboard('{Enter}');

    const alert = page.getByRole('alert');
    await expect.element(alert).toHaveTextContent('A column needs a name.');
    expect(styleOf(alert.element()).color).toBe(rgb(FAILED));
    await expect
      .element(title())
      .toHaveAccessibleDescription('A column needs a name.');
    await expect.element(title()).toHaveValue(' ');
  });

  it('takes the focus when asked, as for a column just added', async () => {
    await render(<Renaming onRename={() => {}} autoFocusTitle />);

    await expect.element(title()).toHaveFocus();
  });

  it('is only a heading when it can’t be renamed', async () => {
    await render(
      <Inspector title="Approve">
        <p>Its fields</p>
      </Inspector>,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Approve'}))
      .toBeVisible();
    expect(page.getByRole('textbox').elements()).toEqual([]);
  });
});
