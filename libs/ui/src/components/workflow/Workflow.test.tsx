import {Bot} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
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
} from './Workflow';

const ACCENT = '#6b76db';

const AMBER = '#e4b64b';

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
  it('adds a column, and renames or removes only once something is picked', async () => {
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
