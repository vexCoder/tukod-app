import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ReadOnly} from '../hooks/read-only';
import {EditInPlace, OneEditAtATime} from './EditInPlace';

type Save = (value: string) => Promise<unknown>;

/** A title that can't be blank and notes that can, as a page has them. */
function Words({
  onTitle = async () => {},
  onNotes = async () => {},
  notes: first = 'Shared by many',
}: {
  onTitle?: Save;
  onNotes?: Save;
  notes?: string;
}) {
  const [title, setTitle] = useState('Google auth');
  const [notes, setNotes] = useState(first);
  return (
    <OneEditAtATime>
      <EditInPlace
        label="Title"
        kind="title"
        value={title}
        required="It needs a title."
        onSave={async next => {
          await onTitle(next);
          setTitle(next);
        }}
      >
        <h1>{title}</h1>
      </EditInPlace>
      <EditInPlace
        label="Notes"
        kind="lines"
        value={notes}
        onSave={async next => {
          await onNotes(next);
          setNotes(next);
        }}
      >
        <p>{notes}</p>
      </EditInPlace>
    </OneEditAtATime>
  );
}

const saves = () => vi.fn<Save>(async () => {});
const field = (name: string) => page.getByRole('textbox', {name});
const pencil = (name: string) =>
  page.getByRole('button', {name: `Edit ${name}`});

describe('EditInPlace', () => {
  it('opens on a double-click with its words, and Enter saves them trimmed', async () => {
    const onTitle = saves();
    await render(<Words onTitle={onTitle} />);

    await page.getByRole('heading', {name: 'Google auth'}).dblClick();
    await expect.element(field('Title')).toHaveFocus();
    await expect.element(field('Title')).toHaveValue('Google auth');
    await field('Title').fill('  Google sign-in ');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('heading', {name: 'Google sign-in'}))
      .toBeVisible();
    await expect.element(field('Title')).not.toBeInTheDocument();
    expect(onTitle.mock.calls).toEqual([['Google sign-in']]);
  });

  it('opens with its pencil, which shows only while its words are hovered', async () => {
    await render(<Words />);
    const shown = () => getComputedStyle(pencil('notes').element()).opacity;
    expect(shown()).toBe('0');

    await page.getByText('Shared by many').hover();
    await expect.poll(shown).toBe('1');
    await pencil('notes').click();

    await expect.element(field('Notes')).toHaveValue('Shared by many');
  });

  it('leaves the words as they were on Esc and on Cancel, and when nothing changed', async () => {
    const onNotes = saves();
    await render(<Words onNotes={onNotes} />);

    await pencil('notes').click();
    await field('Notes').fill('Something else');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByText('Shared by many')).toBeVisible();

    await pencil('notes').click();
    await field('Notes').fill('Something else');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(page.getByText('Shared by many')).toBeVisible();

    await pencil('notes').click();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('Shared by many')).toBeVisible();
    expect(onNotes).not.toHaveBeenCalled();
  });

  it('edits one at a time: asking for another says to finish the open one', async () => {
    await render(<Words />);

    await pencil('title').click();
    await field('Title').fill('Google sign-in');
    await page.getByText('Shared by many').dblClick();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Save or cancel this one first.');
    await expect.element(field('Title')).toHaveFocus();
    await expect.element(field('Title')).toHaveValue('Google sign-in');
    expect(field('Notes').elements()).toEqual([]);

    await userEvent.keyboard('{Escape}');
    await pencil('notes').click();
    await expect.element(field('Notes')).toHaveFocus();
    expect(page.getByRole('alert').elements()).toEqual([]);
  });

  it('refuses a blank one that is needed, and saves one that isn’t', async () => {
    const [onTitle, onNotes] = [saves(), saves()];
    await render(<Words onTitle={onTitle} onNotes={onNotes} />);

    await pencil('title').click();
    await field('Title').fill('  ');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('It needs a title.');
    expect(onTitle).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');

    await pencil('notes').click();
    await field('Notes').fill('');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('button', {name: 'Add notes'}))
      .toBeVisible();
    expect(onNotes.mock.calls).toEqual([['']]);
  });

  it('says why a save was refused, keeping what was typed', async () => {
    await render(
      <Words
        onTitle={() => Promise.reject(new Error('There is no such task.'))}
      />,
    );

    await pencil('title').click();
    await field('Title').fill('Google sign-in');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is no such task.');
    await expect.element(field('Title')).toHaveValue('Google sign-in');
  });

  it('adds a blank one', async () => {
    const onNotes = saves();
    await render(<Words notes="" onNotes={onNotes} />);

    await page.getByRole('button', {name: 'Add notes'}).click();
    await field('Notes').fill('Read by all');
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByText('Read by all')).toBeVisible();
    expect(onNotes.mock.calls).toEqual([['Read by all']]);
  });

  it('lets another open once it is gone while open', async () => {
    function Tabs() {
      const [there, setThere] = useState(true);
      return (
        <OneEditAtATime>
          <button type="button" onClick={() => setThere(false)}>
            Next tab
          </button>
          {there && (
            <EditInPlace label="Notes" kind="lines" value="a" onSave={saves()}>
              <p>a</p>
            </EditInPlace>
          )}
          <EditInPlace label="Title" kind="title" value="b" onSave={saves()}>
            <p>b</p>
          </EditInPlace>
        </OneEditAtATime>
      );
    }
    await render(<Tabs />);
    await pencil('notes').click();
    await page.getByRole('button', {name: 'Next tab'}).click();

    await pencil('title').click();

    await expect.element(field('Title')).toHaveFocus();
  });

  it('only reads on a task that can’t change, with no way to add what is blank', async () => {
    await render(
      <ReadOnly value="cancelled">
        <Words notes="" />
      </ReadOnly>,
    );

    await page.getByRole('heading', {name: 'Google auth'}).dblClick();
    expect(page.getByRole('textbox').elements()).toEqual([]);
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});
