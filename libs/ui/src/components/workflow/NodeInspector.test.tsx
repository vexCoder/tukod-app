import {Play, Send} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import type {ColumnColor} from '../marks/ColumnMark';
import {
  ColorSwatches,
  MessageField,
  NodeInspector,
  PromptPreview,
} from './NodeInspector';

const PURPLE = '#a784e0';
const TEXT = '#e6e6e8';
const FAINT = '#5a5b61';
const CHIP = '#1e1f23'; // bg/chip

describe('NodeInspector', () => {
  it('heads its settings with the node’s icon in its kind’s colour, its name, a bin and what it does', async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <NodeInspector
        kind="action"
        icon={Send}
        title="Send"
        description="Sends a message to one of the workflow's agents, then passes the item on."
        onRemove={onRemove}
      >
        <p>its fields</p>
      </NodeInspector>,
    );
    const inspector = page.getByRole('complementary', {name: 'Send'});

    await expect
      .element(inspector)
      .toHaveTextContent(
        "SendSends a message to one of the workflow's agents, then passes the item on.its fields",
      );
    const title = inspector.getByRole('heading', {name: 'Send'}).element();
    expect(styleOf(title).fontSize).toBe('16px');
    expect(styleOf(inspector.element().querySelector('svg')!).color).toBe(
      rgb(PURPLE),
    );
    await inspector.getByRole('button', {name: 'Remove Send'}).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('has no bin for a node that always stays', async () => {
    await render(
      <NodeInspector
        kind="event"
        icon={Play}
        title="Start"
        description="You press Start."
      />,
    );

    await expect
      .element(page.getByRole('button', {name: 'Remove Start'}))
      .not.toBeInTheDocument();
  });
});

function Message({
  initial,
  onCommit,
}: {
  initial: string;
  onCommit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <MessageField
      value={value}
      onValueChange={setValue}
      onCommit={onCommit}
      blanks={['item.title', 'reply']}
    />
  );
}

describe('MessageField', () => {
  const box = () => page.getByRole('textbox', {name: 'Message'});

  it('puts a blank in where the cursor is, keeping the cursor in the box', async () => {
    const onCommit = vi.fn<(value: string) => void>();
    await render(<Message initial="Do this: ." onCommit={onCommit} />);

    await box().click();
    (box().element() as HTMLTextAreaElement).setSelectionRange(9, 9);
    await page.getByRole('button', {name: 'Put in {item.title}'}).click();

    await expect.element(box()).toHaveValue('Do this: {item.title}.');
    expect(document.activeElement).toBe(box().element());
    expect(onCommit).not.toHaveBeenCalled();
    await userEvent.keyboard('!');
    await expect.element(box()).toHaveValue('Do this: {item.title}!.');
  });

  it('saves once you leave the box', async () => {
    const onCommit = vi.fn<(value: string) => void>();
    await render(<Message initial="Hi" onCommit={onCommit} />);

    await box().fill('Hello');
    await userEvent.tab();

    expect(onCommit.mock.calls.at(-1)).toEqual(['Hello']);
  });

  it('saves a blank put in from outside the box, at the end when it was never in it', async () => {
    const onCommit = vi.fn<(value: string) => void>();
    await render(<Message initial="Reply: " onCommit={onCommit} />);

    page.getByRole('button', {name: 'Put in {reply}'}).element().focus();
    await userEvent.keyboard('{Enter}');

    await expect.element(box()).toHaveValue('Reply: {reply}');
    expect(onCommit.mock.calls).toEqual([['Reply: {reply}']]);
  });

  it('shows its blanks in mono under Blanks', async () => {
    await render(<Message initial="" onCommit={() => {}} />);
    const blanks = page.getByRole('group', {name: 'Blanks'});

    expect(
      blanks
        .getByRole('button')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['{item.title}', '{reply}']);
    expect(
      styleOf(blanks.getByRole('button').first().element()).fontFamily,
    ).toContain('Iosevka');
  });

  it('leads with its blocks, filled, then its blanks, outlined, each row led by its name, then its note', async () => {
    const onCommit = vi.fn<(value: string) => void>();
    function WithBlocks() {
      const [value, setValue] = useState('Do it.');
      return (
        <MessageField
          value={value}
          onValueChange={setValue}
          onCommit={onCommit}
          blocks={['project', 'rules', 'task', 'item']}
          blanks={['item.title']}
          note="A block is the whole current text, filled in when the Send runs."
        />
      );
    }
    await render(<WithBlocks />);
    const blocks = page.getByRole('group', {name: 'Blocks'});
    const blanks = page.getByRole('group', {name: 'Blanks'});

    expect(
      blocks
        .getByRole('button')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['{project}', '{rules}', '{task}', '{item}']);
    const block = styleOf(blocks.getByRole('button').first().element());
    const blank = styleOf(blanks.getByRole('button').first().element());
    expect(block.backgroundColor).toBe(rgb(CHIP));
    expect(block.borderTopWidth).toBe('0px');
    expect(block.fontFamily).toContain('Iosevka');
    expect(blank.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(blank.borderTopWidth).toBe('1px');
    const name = page.getByText('Blocks', {exact: true}).element();
    expect(styleOf(name).width).toBe('40px');
    expect(
      blocks.element().compareDocumentPosition(blanks.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await expect
      .element(
        page.getByText(
          'A block is the whole current text, filled in when the Send runs.',
        ),
      )
      .toBeVisible();

    await page.getByRole('button', {name: 'Put in {item}'}).click();

    await expect.element(box()).toHaveValue('Do it.{item}');
    expect(onCommit.mock.calls).toEqual([['Do it.{item}']]);
  });
});

describe('PromptPreview', () => {
  it('shows what the agent gets, part by part, and folds away', async () => {
    await render(
      <PromptPreview
        title="Preview · as W2 gets it"
        parts={[
          {label: 'tukod · always', text: 'Your folders.'},
          {label: 'This message', text: 'Do W2.'},
        ]}
      />,
    );
    const preview = page.getByRole('group', {name: 'Preview · as W2 gets it'});

    await expect
      .element(preview)
      .toHaveTextContent('tukod · alwaysYour folders.This messageDo W2.');
    expect(styleOf(preview.getByText('Do W2.').element()).fontFamily).toContain(
      'Iosevka',
    );
    await page.getByRole('button', {name: 'Preview · as W2 gets it'}).click();

    await expect.element(preview).not.toBeInTheDocument();
  });

  it('says in faint words why a part is empty, apart from the agent’s own text', async () => {
    await render(
      <PromptPreview
        title="Preview · as written"
        parts={[
          {
            label: 'tukod · always',
            text: 'Added for a work item.',
            empty: true,
          },
          {label: 'This message', text: 'Do it.'},
        ]}
      />,
    );
    const preview = page.getByRole('group', {name: 'Preview · as written'});
    const empty = styleOf(
      preview.getByText('Added for a work item.').element(),
    );
    const text = styleOf(preview.getByText('Do it.').element());

    expect(empty.fontFamily).not.toContain('Iosevka');
    expect(empty.color).toBe(rgb(FAINT));
    expect(text.fontFamily).toContain('Iosevka');
  });
});

describe('ColorSwatches', () => {
  it('offers the ten hues as 14 squares in 22 cells, ringing the picked one', async () => {
    const onValueChange = vi.fn<(color: ColumnColor) => void>();
    function Swatches() {
      const [value, setValue] = useState<ColumnColor>('amber');
      return (
        <ColorSwatches
          value={value}
          onValueChange={next => {
            setValue(next);
            onValueChange(next);
          }}
        />
      );
    }
    await render(<Swatches />);
    const swatches = page.getByRole('radiogroup', {name: 'Colour'});

    expect(
      swatches
        .getByRole('radio')
        .elements()
        .map(e => e.getAttribute('aria-label')),
    ).toEqual([
      'gray',
      'red',
      'orange',
      'amber',
      'green',
      'teal',
      'blue',
      'indigo',
      'purple',
      'pink',
    ]);
    const amber = swatches.getByRole('radio', {name: 'amber'}).element();
    expect(amber.getBoundingClientRect().width).toBe(22);
    expect(amber.querySelector('span')!.getBoundingClientRect().width).toBe(14);
    expect(styleOf(amber).boxShadow).toContain(
      `${rgb(TEXT)} 0px 0px 0px 1.5px inset`,
    );
    await swatches.getByRole('radio', {name: 'teal'}).click();

    expect(onValueChange.mock.calls).toEqual([['teal']]);
    await expect
      .element(swatches.getByRole('radio', {name: 'teal'}))
      .toHaveAttribute('aria-checked', 'true');
  });
});
